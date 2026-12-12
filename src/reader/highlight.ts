import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import rust from "highlight.js/lib/languages/rust";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import json from "highlight.js/lib/languages/json";
import css from "highlight.js/lib/languages/css";
import xml from "highlight.js/lib/languages/xml";
for (const [name, syntax] of Object.entries({
  javascript,
  typescript,
  rust,
  python,
  bash,
  json,
  css,
  xml,
})) {
  hljs.registerLanguage(name, syntax);
}
export function colorize(node: HTMLElement) {
  const language = node.dataset.language!;
  if (hljs.getLanguage(language)) {
    node.innerHTML = hljs.highlight(node.textContent ?? "", { language }).value;
  }
}
