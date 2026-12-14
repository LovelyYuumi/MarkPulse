const languages = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  tsx: "tsx",
  py: "python",
  rs: "rust",
  go: "go",
  sh: "bash",
  bash: "bash",
  sql: "sql",
  css: "css",
  html: "html",
  htm: "html",
  xml: "xml",
  diff: "diff",
  patch: "diff",
  yaml: "yaml",
  yml: "yaml",
  ini: "ini",
  env: "ini",
  toml: "toml",
  cfg: "ini",
  conf: "ini",
} as const;

export function documentFormat(path: string | null) {
  const name = path?.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  if (path === null || ["md", "markdown", "mdown", "mkd"].includes(ext))
    return { kind: "markdown", language: "markdown" } as const;
  if (ext === "pdf") return { kind: "pdf", language: "text" } as const;
  if (ext === "csv" || ext === "tsv") return { kind: "csv", language: "text" } as const;
  if (ext === "json" || ext === "jsonc") return { kind: "json", language: ext } as const;
  if (name.startsWith(".env.")) return { kind: "code", language: "ini" } as const;
  if (Object.hasOwn(languages, ext))
    return { kind: "code", language: languages[ext as keyof typeof languages] } as const;
  return { kind: "text", language: ext === "log" ? "log" : "text" } as const;
}

export type Language = ReturnType<typeof documentFormat>["language"];
