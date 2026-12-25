import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";

export interface RenderOptions {
  allowRemote?: boolean;
}

const ALERT_TITLES: Record<string, string> = {
  note: "说明 · Note",
  tip: "提示 · Tip",
  important: "重要 · Important",
  warning: "警告 · Warning",
  caution: "注意 · Caution",
};

const md = new MarkdownIt({ html: false, linkify: true, breaks: false }).use(
  footnote as unknown as (md: MarkdownIt) => void,
);
const escape = md.utils.escapeHtml;
const fallback = md.renderer.renderToken.bind(md.renderer);
for (const kind of [
  "heading_open",
  "paragraph_open",
  "list_item_open",
  "blockquote_open",
  "tr_open",
  "hr",
]) {
  md.renderer.rules[kind] = (tokens, i, options) => {
    const token = tokens[i];
    if (token.map) {
      token.attrSet("data-source-line", String(token.map[0] + 1));
      token.attrSet("data-source-end", String(token.map[1]));
    }
    return fallback(tokens, i, options);
  };
}
md.renderer.rules.table_open = (tokens, i, options) =>
  '<div class="table-wrap">' + fallback(tokens, i, options);
md.renderer.rules.table_close = (tokens, i, options) => fallback(tokens, i, options) + "</div>";

md.core.ruler.after("inline", "alerts", (state) => {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length - 3; i++) {
    if (
      tokens[i].type !== "blockquote_open" ||
      tokens[i + 1].type !== "paragraph_open" ||
      tokens[i + 2].type !== "inline"
    )
      continue;
    const first = tokens[i + 2].children?.[0];
    if (!first || first.type !== "text") continue;
    const match = first.content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i);
    if (!match) continue;
    const kind = match[1].toLowerCase();
    tokens[i].attrJoin("class", `alert alert-${kind}`);
    tokens[i + 1].attrJoin("class", "alert-title");
    first.content = ALERT_TITLES[kind];
    const nextChild = tokens[i + 2].children?.[1];
    if (nextChild?.type === "softbreak" || nextChild?.type === "hardbreak") {
      // Split the alert title onto its own paragraph so the body keeps normal spacing.
      const rest = tokens[i + 2].children!.slice(2);
      tokens[i + 2].children = [first];
      if (rest.length) {
        const pOpen = new state.Token("paragraph_open", "p", 1);
        const body = new state.Token("inline", "", 0);
        body.children = rest;
        const pClose = new state.Token("paragraph_close", "p", -1);
        tokens.splice(i + 4, 0, pOpen, body, pClose);
      }
    }
  }
});

md.core.ruler.after("inline", "tasks", (state) => {
  state.tokens.forEach((t, i, all) => {
    if (t.type !== "inline" || all[i - 2]?.type !== "list_item_open") return;
    const first = t.children?.[0];
    if (!first || first.type !== "text") return;
    const match = first.content.match(/^\[([ xX])\]\s+/);
    if (!match) return;
    first.content = first.content.slice(match[0].length);
    const check = new state.Token("html_inline", "", 0);
    check.content =
      match[1] === " "
        ? '<input type="checkbox" disabled> '
        : '<input type="checkbox" checked disabled> ';
    t.children?.unshift(check);
    all[i - 2].attrSet("class", "task");
  });
});
md.renderer.rules.image = (tokens, i, _options, env: RenderOptions | undefined) => {
  const token = tokens[i];
  const path = token.attrGet("src") ?? "";
  const alt = escape(token.content || "图片");
  if (/^(?:[a-z]+:|\/|\\)/i.test(path)) {
    if (env?.allowRemote && /^https:\/\//i.test(path)) {
      return '<img decoding="async" data-remote-src="' + escape(path) + '" alt="' + alt + '">';
    }
    const isRemote = /^https?:\/\//i.test(path);
    return (
      '<span class="image-fallback"' +
      (isRemote ? ' data-remote-blocked="1"' : "") +
      ">" +
      alt +
      "（外部图片未加载）</span>"
    );
  }
  return '<img decoding="async" data-path="' + escape(path) + '" alt="' + alt + '">';
};
md.renderer.rules.fence = (tokens, i) => {
  const token = tokens[i];
  const language = escape(token.info.trim().split(/\s+/)[0] || "text");
  return (
    '<div class="fence" data-source-line="' +
    ((token.map?.[0] ?? 0) + 1) +
    '" data-source-end="' +
    (token.map?.[1] ?? 1) +
    '"><div><span>' +
    language +
    '</span><button data-copy>复制</button></div><pre><code data-language="' +
    language +
    '">' +
    escape(token.content) +
    "</code></pre></div>"
  );
};

md.block.ruler.before(
  "fence",
  "specialBlocks",
  (state, start, end, silent) => {
    const line = (n: number) =>
      state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]).trimEnd();
    const first = line(start);
    const yaml = start === 0 && first === "---";
    if (!yaml && !first.startsWith("$$")) return false;
    let last = start;
    if (yaml || first.length < 4 || !first.endsWith("$$")) {
      last++;
      while (
        last < end &&
        (yaml ? !["---", "..."].includes(line(last)) : !line(last).endsWith("$$"))
      )
        last++;
    }
    if (last >= end) return false;
    if (silent) return true;
    const token = state.push(yaml ? "frontmatter" : "equation", "", 0);
    token.map = [start, last + 1];
    token.content = yaml
      ? state.getLines(start + 1, last, 0, false)
      : state
          .getLines(start, last + 1, 0, false)
          .trim()
          .slice(2, -2)
          .trim();
    state.line = last + 1;
    return true;
  },
  { alt: ["paragraph"] },
);
md.inline.ruler.before("escape", "formula", (state, silent) => {
  const pos = state.pos,
    src = state.src;
  if (src[pos] !== "$" || !src[pos + 1] || /[\s$]/.test(src[pos + 1])) return false;
  let stop = pos + 1;
  while (stop < state.posMax && src[stop] !== "\n") {
    if (src[stop] === "$" && src[stop - 1] !== "\\") break;
    stop++;
  }
  if (
    stop >= state.posMax ||
    src[stop] !== "$" ||
    /\s/.test(src[stop - 1]) ||
    /\d/.test(src[stop + 1] ?? "")
  )
    return false;
  if (!silent) state.push("formula", "", 0).content = src.slice(pos + 1, stop);
  state.pos = stop + 1;
  return true;
});
function formatFrontmatter(raw: string) {
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  if (!lines.length || lines.length > 24) return "<pre>" + escape(raw) + "</pre>";
  const pairs: [string, string][] = [];
  for (const line of lines) {
    const match = line.match(/^([A-Za-z0-9_\-\u4e00-\u9fa5]+):\s+(.+)$/);
    if (!match || /^[[{|>]/.test(match[2].trim())) {
      return "<pre>" + escape(raw) + "</pre>";
    }
    pairs.push([match[1], match[2].trim().replace(/^(['"])(.*)\1$/, "$2")]);
  }
  return (
    '<dl class="yaml-meta">' +
    pairs.map(([k, v]) => "<dt>" + escape(k) + "</dt><dd>" + escape(v) + "</dd>").join("") +
    "</dl>"
  );
}
md.renderer.rules.frontmatter = (tokens, i) =>
  '<details class="yaml" data-source-line="1" data-source-end="' +
  tokens[i].map![1] +
  '"><summary>Frontmatter</summary>' +
  formatFrontmatter(tokens[i].content) +
  "</details>";
md.renderer.rules.equation = (tokens, i) =>
  '<div class="formula" data-source-line="' +
  (tokens[i].map![0] + 1) +
  '" data-source-end="' +
  tokens[i].map![1] +
  '">' +
  escape(tokens[i].content) +
  "</div>";
md.renderer.rules.formula = (tokens, i) =>
  '<span class="formula">' + escape(tokens[i].content) + "</span>";

md.core.ruler.after("inline", "sourceLines", (state) => {
  for (const token of state.tokens) {
    if (!token.map || !token.children) continue;
    let line = token.map[0] + 1;
    for (const part of token.children) {
      if (part.type === "softbreak" || part.type === "hardbreak") {
        part.attrSet("data-source-line", String(++line));
      }
    }
  }
});
for (const name of ["softbreak", "hardbreak"]) {
  md.renderer.rules[name] = (tokens, i) =>
    (name === "hardbreak" ? "<br>" : "\n") +
    '<span data-source-line="' +
    tokens[i].attrGet("data-source-line") +
    '"></span>';
}
function collectHeadings(tokens: ReturnType<typeof md.parse>) {
  return tokens.flatMap((t, i) =>
    t.type === "heading_open" && t.map
      ? [
          {
            level: Number(t.tag.slice(1)),
            line: t.map[0] + 1,
            title: tokens[i + 1].children?.map((c) => c.content).join("") || tokens[i + 1].content,
          },
        ]
      : [],
  );
}

function collectCharts(tokens: ReturnType<typeof md.parse>) {
  let heading = "";
  const charts: { line: number; level: number; title: string }[] = [];
  for (const [i, t] of tokens.entries()) {
    if (t.type === "heading_open") heading = tokens[i + 1]?.content ?? "";
    if (t.type !== "fence" || !t.map || !/^mermaid(?:\s|$)/i.test(t.info.trim())) continue;
    const title = t.content.match(/^\s*title\s+(.+)$/im)?.[1] || heading || "Mermaid";
    charts.push({ line: t.map[0] + 1, level: 1, title: charts.length + 1 + " · " + title });
  }
  return charts;
}
export function charts(text: string) {
  return collectCharts(md.parse(text, {}));
}
export function render(text: string, options?: RenderOptions) {
  return md.render(text, options ?? {});
}

export function headings(text: string) {
  return collectHeadings(md.parse(text, {}));
}

export function compilePreview(
  text: string,
  outline: boolean,
  split: boolean,
  allowRemote = false,
) {
  const env: RenderOptions = { allowRemote };
  const tokens = md.parse(text, env);
  return {
    html: split ? md.renderer.render(tokens, md.options, env) : undefined,
    toc: outline ? collectHeadings(tokens) : undefined,
    charts: outline ? collectCharts(tokens) : undefined,
  };
}
