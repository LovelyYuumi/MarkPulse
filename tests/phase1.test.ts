// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { patchPaper } from "../src/reader/patch";
import { findMatches, matches } from "../src/commands/find";
import { slugify, uniqueSlug } from "../src/documents/navigation";
import { documentStats } from "../src/documents/stats";
import { diffLines } from "../src/documents/diff";
import { render } from "../src/reader/render";
import { themes, readingFontStack } from "../src/themes/catalog";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { markdownEditingExtensions } from "../src/editor/markdownActions";

describe("phase 1 core enhancements", () => {
  it("incrementally patches paper blocks and preserves unchanged DOM and Mermaid hosts", () => {
    const paper = document.createElement("div");
    paper.innerHTML =
      '<p data-source-line="1" data-source-end="1">First</p>' +
      '<div class="diagram-host" data-source-line="3" data-source-end="5" data-mermaid-source="graph TD; A-->B;"><span>svg</span></div>' +
      '<p data-source-line="7" data-source-end="7">Third</p>';
    const first = paper.children[0];
    const diagram = paper.children[1];
    const removed: Element[] = [];
    const mounted: Element[] = [];

    const nextHtml =
      '<p data-source-line="1" data-source-end="1">First</p>' +
      '<p data-source-line="2" data-source-end="2">Inserted</p>' +
      '<div class="fence" data-source-line="4" data-source-end="6"><div><span>mermaid</span></div><pre><code data-language="mermaid">graph TD; A-->B;</code></pre></div>' +
      '<p data-source-line="8" data-source-end="8">Third</p>';
    patchPaper(paper, nextHtml, {
      onRemove: (el) => removed.push(el),
      onMount: (el) => mounted.push(el),
    });

    expect(paper.children).toHaveLength(4);
    expect(paper.children[0]).toBe(first);
    expect(paper.children[2]).toBe(diagram);
    expect(paper.children[2].getAttribute("data-source-line")).toBe("4");
    expect(removed).toHaveLength(0);
    expect(mounted).toHaveLength(1);
    expect(mounted[0].textContent).toBe("Inserted");
  });

  it("supports whole-word, regex, invalid regex handling and zero-width guard in find", () => {
    expect(matches("cat catalog scatter", "cat", false, { wholeWord: true })).toEqual([
      { from: 0, to: 3 },
    ]);
    expect(matches("foo123 bar456", "[a-z]+\\d+", false, { regex: true })).toEqual([
      { from: 0, to: 6 },
      { from: 7, to: 13 },
    ]);
    const invalid = findMatches("abc", "[unclosed", false, { regex: true });
    expect(invalid.hits).toEqual([]);
    expect(invalid.error).toBe("正则语法错误");
    // Zero-width regex must terminate cleanly without hanging.
    expect(findMatches("abc", "^", false, { regex: true }).hits).toEqual([]);
  });

  it("normalizes GFM heading slugs and disambiguates duplicates", () => {
    expect(slugify("Hello, World! (v2)")).toBe("hello-world-v2");
    expect(slugify("第一章：架构设计！")).toBe("第一章架构设计");
    const seen = new Map<string, number>();
    expect(uniqueSlug("Intro", seen)).toBe("intro");
    expect(uniqueSlug("Intro", seen)).toBe("intro-1");
    expect(uniqueSlug("Intro", seen)).toBe("intro-2");
  });

  it("counts CJK and Latin words and estimates reading time", () => {
    expect(documentStats("")).toEqual({ words: 0, chars: 0, lines: 0, minutes: 0 });
    const s = documentStats("你好世界\nHello world!");
    expect(s.words).toBe(6);
    expect(s.lines).toBe(2);
    expect(s.minutes).toBe(1);
  });

  it("computes trimmed line diffs and degrades cleanly on large differing regions", () => {
    const { rows, truncated } = diffLines("a\nb\nc\nd", "a\nb2\nc\nd");
    expect(truncated).toBe(false);
    expect(rows.some((r) => r.kind === "del" && r.text === "b")).toBe(true);
    expect(rows.some((r) => r.kind === "add" && r.text === "b2")).toBe(true);
    const bigA = Array.from({ length: 600 }, (_, i) => `a-${i}`).join("\n");
    const bigB = Array.from({ length: 600 }, (_, i) => `b-${i}`).join("\n");
    expect(diffLines(bigA, bigB).truncated).toBe(true);
  });

  it("renders GitHub Alerts, wrapped tables, frontmatter cards and gated remote images", () => {
    const md =
      "---\ntitle: Demo\nauthor: Yuumi\n---\n\n> [!NOTE]\n> Important info\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n![badge](https://example.com/badge.svg)";
    const safeHtml = render(md);
    expect(safeHtml).toContain('class="alert alert-note"');
    expect(safeHtml).toContain('class="alert-title"');
    expect(safeHtml).toContain('<div class="table-wrap"><table>');
    expect(safeHtml).toContain('<dl class="yaml-meta">');
    expect(safeHtml).toContain('data-remote-blocked="1"');
    expect(safeHtml).not.toContain("https://");

    const allowedHtml = render(md, { allowRemote: true });
    expect(allowedHtml).toContain('data-remote-src="https://example.com/badge.svg"');
    expect(render("![bad](http://example.com/x.png)", { allowRemote: true })).not.toContain(
      "http://",
    );
  });

  it("defines distinct semantic and syntax tokens for all themes including Retro CRT", () => {
    expect(themes).toHaveLength(10);
    for (const t of themes) {
      expect(t.danger).toMatch(/^#/);
      expect(t.warning).toMatch(/^#/);
      expect(t.success).toMatch(/^#/);
      expect(t.findBg).toMatch(/^#/);
      expect(t.findCurrentBg).toMatch(/^#/);
    }
    const crt = themes.find((t) => t.id === "crt")!;
    expect(crt.code).toBe("#ffd080");
    expect(crt.keyword).toBe("#7effa1");
    expect(readingFontStack("serif", "")).toContain("Georgia");
    expect(readingFontStack("sans", "", "crt")).toBe("var(--mono)");
    expect(readingFontStack("sans", 'LXGW";evil')).toContain('"LXGWevil"');
  });

  it("supports Markdown editing paste-URL-as-link without losing selections", () => {
    const parent = document.createElement("div");
    const state = EditorState.create({
      doc: "MarkPulse",
      selection: { anchor: 0, head: 9 },
      extensions: [markdown(), markdownEditingExtensions()],
    });
    const view = new EditorView({ state, parent });
    try {
      const paste = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(paste, "clipboardData", {
        value: { getData: () => "https://example.com" },
      });
      view.contentDOM.dispatchEvent(paste);
      expect(view.state.doc.toString()).toBe("[MarkPulse](https://example.com)");
    } finally {
      view.destroy();
    }
  });
});
