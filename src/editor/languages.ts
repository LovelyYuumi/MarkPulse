import { StreamLanguage } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import type { Language } from "../documents/format";

export async function loadLanguage(language: Language): Promise<Extension> {
  switch (language) {
    case "markdown": {
      const [{ markdown, markdownLanguage }, { markdownEditingExtensions }] = await Promise.all([
        import("@codemirror/lang-markdown"),
        import("./markdownActions"),
      ]);
      return [markdown({ base: markdownLanguage }), markdownEditingExtensions()];
    }
    case "javascript":
    case "jsx":
    case "typescript":
    case "tsx":
      return (await import("@codemirror/lang-javascript")).javascript({
        typescript: language === "typescript" || language === "tsx",
        jsx: language === "jsx" || language === "tsx",
      });
    case "json":
    case "jsonc":
      return (await import("@codemirror/lang-json")).json();
    case "css":
      return (await import("@codemirror/lang-css")).css();
    case "html":
      return (await import("@codemirror/lang-html")).html();
    case "xml":
      return (await import("@codemirror/lang-xml")).xml();
    case "python":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/python")).python);
    case "rust":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/rust")).rust);
    case "go":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/go")).go);
    case "sql":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/sql")).standardSQL);
    case "bash":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/shell")).shell);
    case "toml":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/toml")).toml);
    case "yaml":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/yaml")).yaml);
    case "ini":
      return StreamLanguage.define(
        (await import("@codemirror/legacy-modes/mode/properties")).properties,
      );
    case "diff":
      return StreamLanguage.define((await import("@codemirror/legacy-modes/mode/diff")).diff);
    case "text":
    case "log":
      return [];
  }
}
