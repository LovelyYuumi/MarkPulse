import { Facet, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { invoke } from "@tauri-apps/api/core";
import type { ChartStyle, Theme } from "../themes/catalog";
import { addColumn, addRow, parseTable, serializeTable, updateCell } from "./tableModel";
import "./livePreview.css";

export interface LivePreviewContext {
  tabId: number;
  allowOutside: boolean;
  allowRemote: boolean;
  theme: Theme;
  chartStyle: ChartStyle;
  onOpenLink?: (href: string) => void;
}

export const liveContextFacet = Facet.define<LivePreviewContext | null, LivePreviewContext | null>({
  combine: (values) => values.at(-1) ?? null,
});

const MAX_BLOCK_DOC_CHARS = 300000;
const imageUrlCache = new Map<string, string>();

function afterMount(el: HTMLElement, fn: () => void) {
  if (el.isConnected) {
    fn();
    return;
  }
  const schedule =
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame
      : (cb: FrameRequestCallback) => setTimeout(cb, 0);
  schedule(() => {
    if (el.isConnected) fn();
  });
}

function cacheUrl(key: string, url: string) {
  if (imageUrlCache.has(key)) return imageUrlCache.get(key)!;
  if (imageUrlCache.size >= 80) {
    const first = imageUrlCache.keys().next().value!;
    const old = imageUrlCache.get(first)!;
    URL.revokeObjectURL(old);
    imageUrlCache.delete(first);
  }
  imageUrlCache.set(key, url);
  return url;
}

export function lineRangeTouched(state: EditorState, from: number, to: number): boolean {
  const startLine = state.doc.lineAt(Math.max(0, from)).number;
  const endLine = state.doc.lineAt(Math.min(state.doc.length, Math.max(from, to))).number;
  for (const range of state.selection.ranges) {
    const selStart = state.doc.lineAt(range.from).number;
    const selEnd = state.doc.lineAt(range.to).number;
    if (selStart <= endLine && selEnd >= startLine) return true;
  }
  return false;
}

class BulletWidget extends WidgetType {
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-lp-bullet";
    span.textContent = "•";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-lp-hr";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

class TaskCheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly from: number,
    readonly to: number,
  ) {
    super();
  }
  eq(other: TaskCheckboxWidget) {
    return other.checked === this.checked && other.from === this.from && other.to === this.to;
  }
  toDOM(view: EditorView) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "cm-lp-task";
    input.checked = this.checked;
    input.setAttribute("aria-label", this.checked ? "标记为未完成" : "标记为已完成");
    input.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    input.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const current = view.state.sliceDoc(this.from, this.to);
      const next = /^\[[xX]\]$/.test(current) ? "[ ]" : "[x]";
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: next },
        userEvent: "input.task",
      });
    });
    return input;
  }
  ignoreEvent() {
    return true;
  }
}

class InlineMathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly from: number,
  ) {
    super();
  }
  eq(other: InlineMathWidget) {
    return other.tex === this.tex && other.from === this.from;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "cm-lp-inline-math";
    span.textContent = "$" + this.tex + "$";
    span.title = "点击编辑公式";
    span.addEventListener("click", (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 1 } });
      view.focus();
    });
    import("../reader/enrich")
      .then(({ typeset }) => {
        afterMount(span, () => {
          span.textContent = this.tex;
          typeset(span).catch(() => {
            if (span.isConnected) span.textContent = "$" + this.tex + "$";
          });
        });
      })
      .catch(() => {
        if (span.isConnected) span.textContent = "$" + this.tex + "$";
      });
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

function makeTools(buttons: { label: string; onClick: () => void }[]) {
  const bar = document.createElement("div");
  bar.className = "cm-lp-block-tools";
  for (const b of buttons) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = b.label;
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.onClick();
    });
    bar.append(btn);
  }
  return bar;
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly to: number,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source && other.from === this.from && other.to === this.to;
  }
  toDOM(view: EditorView) {
    const root = document.createElement("div");
    root.className = "cm-lp-block";
    const parsed = parseTable(this.source);
    if (!parsed) {
      root.textContent = this.source;
      return root;
    }

    const commitModel = (nextModel: NonNullable<ReturnType<typeof parseTable>>) => {
      const serialized = serializeTable(nextModel);
      if (serialized === this.source) return;
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: serialized },
        userEvent: "input.table",
      });
    };

    const tools = makeTools([
      { label: "+ 行", onClick: () => commitModel(addRow(parsed)) },
      { label: "+ 列", onClick: () => commitModel(addColumn(parsed)) },
      {
        label: "源码",
        onClick: () => {
          view.dispatch({ selection: { anchor: this.from } });
          view.focus();
        },
      },
    ]);
    root.append(tools);

    const wrap = document.createElement("div");
    wrap.className = "cm-lp-table-wrap";
    const table = document.createElement("table");
    const thead = table.createTHead();
    const hRow = thead.insertRow();

    const makeEditableCell = (tag: "th" | "td", text: string, rowIdx: number, colIdx: number) => {
      const cell = document.createElement(tag);
      cell.contentEditable = "true";
      cell.textContent = text;
      const align = parsed.alignments[colIdx];
      if (align && align !== "none") cell.style.textAlign = align;
      const save = () => {
        const nextVal = cell.textContent ?? "";
        if (nextVal !== text) commitModel(updateCell(parsed, rowIdx, colIdx, nextVal));
      };
      cell.addEventListener("blur", save);
      cell.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          cell.blur();
        }
        if (e.key === "Escape") {
          cell.textContent = text;
          cell.blur();
        }
      });
      return cell;
    };

    parsed.headers.forEach((h, c) => hRow.append(makeEditableCell("th", h, -1, c)));
    const tbody = table.createTBody();
    parsed.rows.forEach((r, ri) => {
      const tr = tbody.insertRow();
      r.forEach((val, ci) => tr.append(makeEditableCell("td", val, ri, ci)));
    });
    wrap.append(table);
    root.append(wrap);
    return root;
  }
  ignoreEvent() {
    return true;
  }
}

class BlockImageWidget extends WidgetType {
  constructor(
    readonly alt: string,
    readonly src: string,
    readonly from: number,
    readonly ctx: LivePreviewContext | null,
  ) {
    super();
  }
  eq(other: BlockImageWidget) {
    return (
      other.alt === this.alt &&
      other.src === this.src &&
      other.from === this.from &&
      other.ctx?.allowOutside === this.ctx?.allowOutside &&
      other.ctx?.allowRemote === this.ctx?.allowRemote &&
      other.ctx?.tabId === this.ctx?.tabId
    );
  }
  toDOM(view: EditorView) {
    const figure = document.createElement("figure");
    figure.className = "cm-lp-block cm-lp-image";
    figure.append(
      makeTools([
        {
          label: "源码",
          onClick: () => {
            view.dispatch({ selection: { anchor: this.from } });
            view.focus();
          },
        },
      ]),
    );
    const status = document.createElement("div");
    status.className = "cm-lp-placeholder";
    status.textContent = `加载图片：${this.alt || this.src}`;
    figure.append(status);

    const ctx = this.ctx;
    const isRemote = /^https:\/\//i.test(this.src);
    if (isRemote && !ctx?.allowRemote) {
      status.textContent = `远程图片已拦截：${this.alt || this.src}（可在设置或阅读模式按需允许）`;
      return figure;
    }
    if (!ctx) return figure;
    if (/^(?:http:|javascript:|data:|\/|\\)/i.test(this.src)) {
      status.textContent = `不支持的图片地址：${this.alt || this.src}`;
      return figure;
    }
    const key = isRemote
      ? `remote:${this.src}`
      : `local:${ctx.tabId}:${this.src}:${ctx.allowOutside}`;
    const showImg = (url: string, requireConnected = true) => {
      if (requireConnected && !figure.isConnected) return;
      const img = document.createElement("img");
      img.src = url;
      img.alt = this.alt;
      status.replaceWith(img);
      if (this.alt) {
        const cap = document.createElement("figcaption");
        cap.textContent = this.alt;
        figure.append(cap);
      }
    };
    const cached = imageUrlCache.get(key);
    if (cached) {
      showImg(cached, false);
      return figure;
    }
    const promise = isRemote
      ? invoke<ArrayBuffer>("remote_image_bytes", { key: ctx.tabId, url: this.src })
      : invoke<ArrayBuffer>("image_bytes", {
          key: ctx.tabId,
          relative: decodeURIComponent(this.src),
          allowOutside: ctx.allowOutside,
        });
    promise
      .then(async (data) => {
        const blob = /\.svg(\?|$)/i.test(this.src)
          ? await (await import("../reader/diagrams/vector")).localSvg(data)
          : new Blob([data]);
        const url = cacheUrl(key, URL.createObjectURL(blob));
        afterMount(figure, () => showImg(url));
      })
      .catch(() => {
        afterMount(status, () => {
          status.textContent = `图片无法加载：${this.alt || this.src}`;
        });
      });
    return figure;
  }
  ignoreEvent() {
    return true;
  }
}

class MathBlockWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly from: number,
  ) {
    super();
  }
  eq(other: MathBlockWidget) {
    return other.tex === this.tex && other.from === this.from;
  }
  toDOM(view: EditorView) {
    const div = document.createElement("div");
    div.className = "cm-lp-block cm-lp-math-block";
    div.title = "点击编辑公式";
    div.textContent = this.tex;
    div.addEventListener("click", () => {
      view.dispatch({ selection: { anchor: this.from + 2 } });
      view.focus();
    });
    import("../reader/enrich")
      .then(({ typeset }) => {
        afterMount(div, () => {
          typeset(div).catch(() => {});
        });
      })
      .catch(() => {});
    return div;
  }
  ignoreEvent() {
    return true;
  }
}

class MermaidBlockWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly ctx: LivePreviewContext | null,
  ) {
    super();
  }
  eq(other: MermaidBlockWidget) {
    return (
      other.source === this.source &&
      other.from === this.from &&
      other.ctx?.theme.id === this.ctx?.theme.id &&
      other.ctx?.chartStyle === this.ctx?.chartStyle
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp-block cm-lp-mermaid";
    wrap.append(
      makeTools([
        {
          label: "源码",
          onClick: () => {
            view.dispatch({ selection: { anchor: this.from } });
            view.focus();
          },
        },
      ]),
    );
    const placeholder = document.createElement("div");
    placeholder.className = "cm-lp-placeholder";
    placeholder.textContent = "正在绘制 Mermaid 图表…";
    wrap.append(placeholder);
    if (!this.ctx) return wrap;
    const { theme, chartStyle } = this.ctx;
    import("../reader/diagrams/drawing")
      .then(({ draw }) => draw(this.source, { theme, style: chartStyle }, () => true))
      .then((drawing) => {
        afterMount(wrap, () => {
          const img = document.createElement("img");
          img.src = drawing.url;
          img.alt = "Mermaid 图表";
          placeholder.replaceWith(img);
        });
      })
      .catch(() => {
        afterMount(placeholder, () => {
          placeholder.textContent = "图表语法有误，点击「源码」查看";
        });
      });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

const ALERT_CLASS: Record<string, string> = {
  NOTE: "cm-lp-alert-note",
  TIP: "cm-lp-alert-tip",
  IMPORTANT: "cm-lp-alert-important",
  WARNING: "cm-lp-alert-warning",
  CAUTION: "cm-lp-alert-caution",
};

function buildBlockDecorations(state: EditorState): DecorationSet {
  if (state.doc.length > MAX_BLOCK_DOC_CHARS) return Decoration.none;
  const ctx = state.facet(liveContextFacet);
  const pending: { from: number; to: number; deco: Decoration }[] = [];
  const fencedRanges: [number, number][] = [];

  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Table") {
        if (lineRangeTouched(state, node.from, node.to)) return false;
        const src = state.sliceDoc(node.from, node.to);
        if (parseTable(src)) {
          pending.push({
            from: node.from,
            to: node.to,
            deco: Decoration.replace({
              widget: new TableWidget(src, node.from, node.to),
              block: true,
            }),
          });
          return false;
        }
      }
      if (node.name === "FencedCode") {
        fencedRanges.push([node.from, node.to]);
        const firstLine = state.doc.lineAt(node.from).text;
        if (/^\s*(?:```|~~~)\s*mermaid\b/i.test(firstLine)) {
          if (lineRangeTouched(state, node.from, node.to)) return false;
          const startLine = state.doc.lineAt(node.from);
          const endLine = state.doc.lineAt(node.to);
          if (endLine.number > startLine.number + 1) {
            const inner = state.sliceDoc(state.doc.line(startLine.number + 1).from, endLine.from);
            pending.push({
              from: node.from,
              to: node.to,
              deco: Decoration.replace({
                widget: new MermaidBlockWidget(inner, node.from, ctx),
                block: true,
              }),
            });
            return false;
          }
        }
      }
      if (node.name === "Paragraph") {
        const text = state.sliceDoc(node.from, node.to).trim();
        const imgMatch = text.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
        if (imgMatch && !lineRangeTouched(state, node.from, node.to)) {
          pending.push({
            from: node.from,
            to: node.to,
            deco: Decoration.replace({
              widget: new BlockImageWidget(imgMatch[1], imgMatch[2], node.from, ctx),
              block: true,
            }),
          });
          return false;
        }
        // Fallback table recognition when a plain CommonMark parser is active.
        if (
          text.includes("|") &&
          text.includes("\n") &&
          !lineRangeTouched(state, node.from, node.to) &&
          parseTable(text)
        ) {
          pending.push({
            from: node.from,
            to: node.to,
            deco: Decoration.replace({
              widget: new TableWidget(text, node.from, node.to),
              block: true,
            }),
          });
          return false;
        }
      }
    },
  });

  // Detect standalone $$ ... $$ display math blocks outside fenced code blocks.
  const lineCount = state.doc.lines;
  for (let i = 1; i <= lineCount; i++) {
    const line = state.doc.line(i);
    if (!line.text.trim().startsWith("$$")) continue;
    const trimmed = line.text.trim();
    let endIdx = i;
    if (trimmed.length >= 4 && trimmed.endsWith("$$")) {
      // Single-line display formula $$...$$
    } else {
      endIdx++;
      while (endIdx <= lineCount && !state.doc.line(endIdx).text.trim().endsWith("$$")) {
        endIdx++;
      }
      if (endIdx > lineCount) break;
    }
    const from = line.from;
    const to = state.doc.line(endIdx).to;
    if (
      !fencedRanges.some(([fs, fe]) => from < fe && to > fs) &&
      !lineRangeTouched(state, from, to) &&
      !pending.some((p) => from < p.to && to > p.from)
    ) {
      const raw = state.sliceDoc(from, to).trim();
      const tex = raw.slice(2, -2).trim();
      pending.push({
        from,
        to,
        deco: Decoration.replace({
          widget: new MathBlockWidget(tex, from),
          block: true,
        }),
      });
    }
    i = endIdx;
  }

  pending.sort((a, b) => a.from - b.from || a.to - b.to);
  const ranges: Range<Decoration>[] = [];
  let lastTo = -1;
  for (const item of pending) {
    if (item.from < lastTo) continue;
    ranges.push(item.deco.range(item.from, item.to));
    lastTo = item.to;
  }
  return Decoration.set(ranges, true);
}

export const liveBlockField = StateField.define<DecorationSet>({
  create(state) {
    return buildBlockDecorations(state);
  },
  update(value, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.reconfigured ||
      syntaxTree(tr.state) !== syntaxTree(tr.startState)
    ) {
      return buildBlockDecorations(tr.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function buildInlineDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const items: { from: number; to: number; deco: Decoration; isReplace: boolean }[] = [];
  const lineDecorations = new Map<number, string[]>();
  const addLineClass = (lineNo: number, cls: string) => {
    const arr = lineDecorations.get(lineNo);
    if (arr) {
      if (!arr.includes(cls)) arr.push(cls);
    } else lineDecorations.set(lineNo, [cls]);
  };
  const codeRanges: [number, number][] = [];

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const touched = lineRangeTouched(state, node.from, node.to);

        if (node.name.startsWith("ATXHeading")) {
          const level = node.name.slice(-1);
          const line = state.doc.lineAt(node.from);
          addLineClass(line.number, `cm-lp-h${level}`);
          return;
        }
        if (node.name === "HeaderMark") {
          const line = state.doc.lineAt(node.from);
          if (!lineRangeTouched(state, line.from, line.to)) {
            const after = state.sliceDoc(node.to, Math.min(line.to, node.to + 1)) === " " ? 1 : 0;
            items.push({
              from: node.from,
              to: node.to + after,
              deco: Decoration.replace({}),
              isReplace: true,
            });
          }
          return;
        }
        if (node.name === "StrongEmphasis") {
          items.push({
            from: node.from,
            to: node.to,
            deco: Decoration.mark({ class: "cm-lp-strong" }),
            isReplace: false,
          });
          return;
        }
        if (node.name === "Emphasis") {
          items.push({
            from: node.from,
            to: node.to,
            deco: Decoration.mark({ class: "cm-lp-em" }),
            isReplace: false,
          });
          return;
        }
        if (node.name === "Strikethrough") {
          items.push({
            from: node.from,
            to: node.to,
            deco: Decoration.mark({ class: "cm-lp-strike" }),
            isReplace: false,
          });
          return;
        }
        if (node.name === "InlineCode") {
          codeRanges.push([node.from, node.to]);
          items.push({
            from: node.from,
            to: node.to,
            deco: Decoration.mark({ class: "cm-lp-code" }),
            isReplace: false,
          });
          return;
        }
        if (
          (node.name === "EmphasisMark" ||
            node.name === "StrikethroughMark" ||
            node.name === "CodeMark") &&
          !touched
        ) {
          const parent = node.node.parent;
          if (!parent || !lineRangeTouched(state, parent.from, parent.to)) {
            items.push({
              from: node.from,
              to: node.to,
              deco: Decoration.replace({}),
              isReplace: true,
            });
          }
          return;
        }
        if (node.name === "Link" && !touched) {
          const urlNode = node.node.getChild("URL");
          const href = urlNode ? state.sliceDoc(urlNode.from, urlNode.to) : "";
          const marks = node.node.getChildren("LinkMark");
          if (marks.length >= 2 && href) {
            items.push({
              from: marks[0].from,
              to: marks[0].to,
              deco: Decoration.replace({}),
              isReplace: true,
            });
            items.push({
              from: marks[1].from,
              to: node.to,
              deco: Decoration.replace({}),
              isReplace: true,
            });
            items.push({
              from: marks[0].to,
              to: marks[1].from,
              deco: Decoration.mark({
                class: "cm-lp-link",
                attributes: { "data-lp-href": href },
              }),
              isReplace: false,
            });
          }
          return false;
        }
        if (node.name === "Blockquote") {
          const startL = state.doc.lineAt(node.from).number;
          const endL = state.doc.lineAt(node.to).number;
          const firstText = state.doc.line(startL).text;
          const alertMatch = firstText.match(/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);
          const alertClass = alertMatch ? ALERT_CLASS[alertMatch[1].toUpperCase()] : "";
          for (let ln = startL; ln <= endL; ln++) {
            addLineClass(ln, "cm-lp-quote");
            if (alertClass) {
              addLineClass(ln, "cm-lp-alert");
              addLineClass(ln, alertClass);
            }
          }
          return;
        }
        if (node.name === "QuoteMark" && !touched) {
          const line = state.doc.lineAt(node.from);
          const after = state.sliceDoc(node.to, Math.min(line.to, node.to + 1)) === " " ? 1 : 0;
          items.push({
            from: node.from,
            to: node.to + after,
            deco: Decoration.replace({}),
            isReplace: true,
          });
          return;
        }
        if (node.name === "HorizontalRule" && !touched) {
          items.push({
            from: node.from,
            to: node.to,
            deco: Decoration.replace({ widget: new HrWidget() }),
            isReplace: true,
          });
          return;
        }
        if (node.name === "ListMark" && !touched) {
          const markText = state.sliceDoc(node.from, node.to);
          const isTask = node.node.parent?.getChild("Task") != null;
          if (!isTask && /^[-*+]$/.test(markText)) {
            items.push({
              from: node.from,
              to: node.to,
              deco: Decoration.replace({ widget: new BulletWidget() }),
              isReplace: true,
            });
          }
          return;
        }
        if (node.name === "TaskMarker") {
          const caretInside = state.selection.ranges.some(
            (r) => r.from <= node.to && r.to >= node.from,
          );
          if (caretInside) return;
          const markText = state.sliceDoc(node.from, node.to);
          const checked = /^\[[xX]\]$/.test(markText);
          items.push({
            from: node.from,
            to: node.to,
            deco: Decoration.replace({
              widget: new TaskCheckboxWidget(checked, node.from, node.to),
            }),
            isReplace: true,
          });
          return;
        }
        if (node.name === "FencedCode") {
          codeRanges.push([node.from, node.to]);
          const startL = state.doc.lineAt(node.from).number;
          const endL = state.doc.lineAt(node.to).number;
          for (let ln = startL; ln <= endL; ln++) {
            addLineClass(ln, "cm-lp-codeblock");
          }
          if (!touched) {
            addLineClass(startL, "cm-lp-fence-meta");
            if (endL > startL) addLineClass(endL, "cm-lp-fence-meta");
          }
          return false;
        }
      },
    });

    // Single-line inline math ($...$) scan outside fenced/inline code.
    const startLine = state.doc.lineAt(from).number;
    const endLine = state.doc.lineAt(to).number;
    for (let ln = startLine; ln <= endLine; ln++) {
      const line = state.doc.line(ln);
      if (!line.text.includes("$") || lineRangeTouched(state, line.from, line.to)) continue;
      if (codeRanges.some(([cs, ce]) => line.from >= cs && line.from < ce)) continue;
      const re = /(?<![\\$\d])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(line.text)) !== null) {
        const mf = line.from + match.index;
        const mt = mf + match[0].length;
        if (codeRanges.some(([cs, ce]) => mf < ce && mt > cs)) continue;
        items.push({
          from: mf,
          to: mt,
          deco: Decoration.replace({ widget: new InlineMathWidget(match[1], mf) }),
          isReplace: true,
        });
      }
    }
  }

  for (const [ln, classes] of lineDecorations) {
    const lineStart = state.doc.line(ln).from;
    items.push({
      from: lineStart,
      to: lineStart,
      deco: Decoration.line({ class: classes.join(" ") }),
      isReplace: false,
    });
  }

  // Deduplicate overlapping replace ranges, then let Decoration.set handle stable sorting.
  const replaceItems = items
    .filter((item) => item.isReplace)
    .sort((a, b) => a.from - b.from || b.to - a.to);
  const ranges: Range<Decoration>[] = [];
  let lastReplaceTo = -1;
  for (const item of replaceItems) {
    if (item.from < lastReplaceTo) continue;
    ranges.push(item.deco.range(item.from, item.to));
    lastReplaceTo = Math.max(lastReplaceTo, item.to);
  }
  for (const item of items) {
    if (!item.isReplace) ranges.push(item.deco.range(item.from, item.to));
  }
  return Decoration.set(ranges, true);
}

export const liveInlinePlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildInlineDecorations(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      ) {
        this.decorations = buildInlineDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export function livePreviewExtensions(context: LivePreviewContext): Extension[] {
  return [
    liveContextFacet.of(context),
    EditorView.editorAttributes.of({ class: "cm-live-preview" }),
    liveBlockField,
    liveInlinePlugin,
    EditorView.domEventHandlers({
      click(event, view) {
        const target =
          event.target instanceof Element ? event.target.closest("[data-lp-href]") : null;
        if (!target || !(event.metaKey || event.ctrlKey)) return false;
        const href = target.getAttribute("data-lp-href");
        const ctx = view.state.facet(liveContextFacet);
        if (href && ctx?.onOpenLink) {
          event.preventDefault();
          ctx.onOpenLink(href);
          return true;
        }
        return false;
      },
    }),
  ];
}
