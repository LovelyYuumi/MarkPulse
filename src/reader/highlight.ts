import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";

const loaders: Record<string, () => Promise<{ default: LanguageFn }>> = {
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  rust: () => import("highlight.js/lib/languages/rust"),
  python: () => import("highlight.js/lib/languages/python"),
  bash: () => import("highlight.js/lib/languages/bash"),
  json: () => import("highlight.js/lib/languages/json"),
  css: () => import("highlight.js/lib/languages/css"),
  xml: () => import("highlight.js/lib/languages/xml"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
  ini: () => import("highlight.js/lib/languages/ini"),
  diff: () => import("highlight.js/lib/languages/diff"),
  sql: () => import("highlight.js/lib/languages/sql"),
  go: () => import("highlight.js/lib/languages/go"),
};
const aliases: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  rs: "rust",
  py: "python",
  sh: "bash",
  shell: "bash",
  html: "xml",
  jsonc: "json",
  yml: "yaml",
  toml: "ini",
  patch: "diff",
};
export async function highlight(text: string, name: string) {
  const key = name.toLowerCase();
  const language = Object.hasOwn(aliases, key) ? aliases[key] : key;
  if (language === "log") {
    if (!hljs.getLanguage(language))
      hljs.registerLanguage(language, () => ({
        contains: [
          { className: "literal", begin: /\b(?:FATAL|ERROR|WARN(?:ING)?)\b/ },
          { className: "title", begin: /\bINFO\b/ },
          { className: "comment", begin: /\b(?:DEBUG|TRACE)\b/ },
        ],
      }));
  } else {
    if (!Object.hasOwn(loaders, language)) return;
    if (!hljs.getLanguage(language)) {
      const syntax = await loaders[language]();
      if (!hljs.getLanguage(language)) hljs.registerLanguage(language, syntax.default);
    }
  }
  return hljs.highlight(text, { language }).value;
}
export async function colorize(node: HTMLElement) {
  const html = await highlight(node.textContent ?? "", node.dataset.language!);
  if (html !== undefined && node.isConnected) node.innerHTML = html;
}
