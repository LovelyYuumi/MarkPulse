import { describe, expect, it } from "vitest";
import { documentFormat } from "../src/documents/format";
import { loadLanguage } from "../src/editor/languages";
import { highlight } from "../src/reader/highlight";
import { EditorState } from "@codemirror/state";

describe("text file formats", () => {
  it.each([
    [null, "markdown"],
    ["a.MDOWN", "markdown"],
    ["a.txt", "text"],
    ["a.LOG", "text"],
    ["a.csv", "csv"],
    ["a.tsv", "csv"],
    ["a.JSONC", "json"],
    ["a.json", "json"],
    ["C:\\a.md\\.env", "code"],
    [".env.local", "code"],
    ["path.ts/README", "text"],
    ["example.unknown", "text"],
    ["test.constructor", "text"],
    ["a.patch", "code"],
  ])("%s routes to %s", (name, kind) => {
    expect(documentFormat(name).kind).toBe(kind);
  });
  it("loads each editor language only on demand and keeps the input", async () => {
    for (const ext of [
      "md",
      "txt",
      "log",
      "csv",
      "json",
      "jsonc",
      "yaml",
      "yml",
      "toml",
      "xml",
      "ini",
      "env",
      "js",
      "ts",
      "py",
      "rs",
      "go",
      "sh",
      "sql",
      "css",
      "html",
      "diff",
    ]) {
      const { language } = documentFormat("a." + ext);
      const doc = "<script>5 < 9</script>\n# title";
      const state = EditorState.create({ doc, extensions: await loadLanguage(language) });
      expect(state.doc.toString()).toBe(doc);
      const html = await highlight(doc, language);
      if (language !== "text" && language !== "markdown") {
        expect(html).toBeDefined();
        expect(html).not.toContain("<script>");
      }
    }
  });
  it("keeps unknown fence names inert", async () => {
    expect(await highlight("test", "constructor")).toBeUndefined();
    expect(await highlight("test", "__proto__")).toBeUndefined();
  });
});
