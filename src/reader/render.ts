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
    '"><div><span>' +
    language +
    '</span><button data-copy>复制</button></div><pre><code data-language="' +
    language +
    '">' +
    escape(token.content) +
    "</code></pre></div>"
  );
};
export function render(text: string) {
  return md.render(text);
}
