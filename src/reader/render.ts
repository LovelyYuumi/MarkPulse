import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";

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
md.renderer.rules.image = (tokens, i) => {
  const token = tokens[i];
  const path = token.attrGet("src") ?? "";
  const alt = escape(token.content || "图片");
  if (/^(?:[a-z]+:|\/|\\)/i.test(path))
    return '<span class="image-fallback">' + alt + "（外部图片未加载）</span>";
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
md.renderer.rules.frontmatter = (tokens, i) =>
  '<details class="yaml" data-source-line="1" data-source-end="' +
  tokens[i].map![1] +
  '"><summary>Frontmatter</summary><pre>' +
  escape(tokens[i].content) +
  "</pre></details>";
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
export function render(text: string) {
  return md.render(text);
}

export function headings(text: string) {
  return collectHeadings(md.parse(text, {}));
}

export function compilePreview(text: string, outline: boolean, split: boolean) {
  const env = {};
  const tokens = md.parse(text, env);
  return {
    html: split ? md.renderer.render(tokens, md.options, env) : undefined,
    toc: outline ? collectHeadings(tokens) : undefined,
    charts: outline ? collectCharts(tokens) : undefined,
  };
}
