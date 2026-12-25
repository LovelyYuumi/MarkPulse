// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { history, undo } from "@codemirror/commands";
import {
  addColumn,
  addRow,
  parseTable,
  removeColumn,
  removeRow,
  serializeTable,
  updateCell,
} from "../src/editor/tableModel";
import { livePreviewExtensions } from "../src/editor/livePreview";
import { themeById } from "../src/themes/catalog";

describe("phase 3 markdown table model", () => {
  it("parses alignments, escapes pipes and supports row/column mutations", () => {
    const raw =
      "| 名称 | 数量 | 备注 |\n| :--- | :---: | ---: |\n| A | 1 | hello |\n| B | 2 | world |";
    const parsed = parseTable(raw)!;
    expect(parsed.headers).toEqual(["名称", "数量", "备注"]);
    expect(parsed.alignments).toEqual(["left", "center", "right"]);
    expect(parsed.rows).toHaveLength(2);

    const updated = updateCell(parsed, 0, 2, "a|b");
    expect(serializeTable(updated)).toContain("a\\|b");

    const withRow = addRow(updated);
    expect(withRow.rows).toHaveLength(3);
    const withCol = addColumn(withRow);
    expect(withCol.headers).toHaveLength(4);
    expect(removeRow(withCol, 0).rows).toHaveLength(2);
    expect(removeColumn(withCol, 3).headers).toHaveLength(3);
  });
});

describe("phase 3 CodeMirror 6 hybrid live preview", () => {
  const ctx = {
    tabId: 1,
    allowOutside: false,
    allowRemote: false,
    theme: themeById("white"),
    chartStyle: "soft" as const,
  };

  it("hides markup on untouched lines, reveals on cursor entry, and toggles task checkboxes undoably", () => {
    const doc = [
      "# 标题",
      "",
      "**粗体** 与 *斜体*",
      "",
      "- [ ] 待办",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "$$",
      "E = mc^2",
      "$$",
      "",
      "```mermaid",
      "graph TD",
      "A --> B",
      "```",
      "",
      "末行",
    ].join("\n");

    const parent = document.createElement("div");
    document.body.append(parent);
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [history(), markdown({ base: markdownLanguage }), livePreviewExtensions(ctx)],
    });
    const view = new EditorView({ state, parent });
    try {
      expect(view.dom.classList.contains("cm-live-preview")).toBe(true);
      // Untouched heading line hides '#' mark and adds heading styling class.
      expect(view.dom.querySelector(".cm-lp-h1")?.textContent).toBe("标题");
      // Untouched table and math blocks render as interactive block widgets.
      expect(view.dom.querySelector(".cm-lp-table-wrap table")).toBeTruthy();
      expect(view.dom.querySelector(".cm-lp-math-block")).toBeTruthy();
      expect(view.dom.querySelector(".cm-lp-mermaid")).toBeTruthy();

      // Clicking task checkbox updates markdown source and supports single-step undo.
      const checkbox = view.dom.querySelector<HTMLInputElement>("input.cm-lp-task")!;
      expect(checkbox.checked).toBe(false);
      checkbox.click();
      expect(view.state.doc.toString()).toContain("- [x] 待办");
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).toContain("- [ ] 待办");

      // Clicking '+ 行' on the interactive table appends a row atomically and undoably.
      const addRowBtn = Array.from(
        view.dom.querySelectorAll<HTMLButtonElement>(".cm-lp-block-tools button"),
      ).find((b) => b.textContent === "+ 行")!;
      addRowBtn.click();
      expect(view.state.doc.toString()).toContain("|  |  |");
      expect(undo(view)).toBe(true);
      expect(view.state.doc.toString()).not.toContain("|  |  |");

      // Moving cursor onto heading line immediately reveals raw '#' markup.
      view.dispatch({ selection: { anchor: 0 } });
      expect(view.dom.querySelector(".cm-lp-h1")?.textContent).toBe("# 标题");
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it("handles line-start emphasis, nested alerts/links, fenced $$ blocks and task caret reveal without errors", () => {
    const doc = [
      "**bold**",
      "***nested***",
      "> [!NOTE]",
      "> [link](https://example.com)",
      "",
      "```markdown",
      "$$",
      "a + b",
      "$$",
      "```",
      "",
      "- [ ] edit me",
    ].join("\n");
    const parent = document.createElement("div");
    document.body.append(parent);
    const state = EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [history(), markdown({ base: markdownLanguage }), livePreviewExtensions(ctx)],
    });
    const view = new EditorView({ state, parent });
    try {
      expect(view.dom.querySelector(".cm-lp-alert-note")).toBeTruthy();
      expect(view.dom.querySelector(".cm-lp-link")?.getAttribute("data-lp-href")).toBe(
        "https://example.com",
      );
      // Display math delimiters inside a fenced code block must NOT turn into a math widget.
      expect(view.dom.querySelector(".cm-lp-math-block")).toBeNull();
      expect(view.dom.querySelector("input.cm-lp-task")).toBeTruthy();

      // Moving the caret inside the task marker reveals raw '[ ]'.
      const markerPos = doc.indexOf("[ ]") + 1;
      view.dispatch({ selection: { anchor: markerPos } });
      expect(view.dom.querySelector("input.cm-lp-task")).toBeNull();
      expect(view.dom.textContent).toContain("- [ ] edit me");
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it("renders inline and block math widgets even after deferred DOM attachment", async () => {
    const doc = ["行内 $E=mc^2$ 公式", "", "$$", "a^2 + b^2 = c^2", "$$", "", "末行"].join("\n");
    const parent = document.createElement("div");
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [history(), markdown({ base: markdownLanguage }), livePreviewExtensions(ctx)],
    });
    // Create view while detached to simulate CodeMirror mounting widgets after microtask resolution.
    const view = new EditorView({ state, parent });
    document.body.append(parent);
    try {
      await new Promise((r) => setTimeout(r, 40));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      expect(view.dom.querySelector(".cm-lp-inline-math .katex")).toBeTruthy();
      expect(view.dom.querySelector(".cm-lp-math-block .katex")).toBeTruthy();
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});
