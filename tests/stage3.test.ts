import { it, describe, expect } from "vitest";
import { rows } from "../src/reader/csv";
import { inspectJson, prettyJson, segments } from "../src/reader/json";
import { render, headings } from "../src/reader/render";
import { commandList, fuzzy, resolveKey } from "../src/commands/registry";
import { matches } from "../src/commands/find";
import { locate } from "../src/sync/scroll";
import { themes, defaults, currentTheme } from "../src/themes/catalog";

describe("source maps", () => {
  it("tracks inline and display math without parsing code or raw HTML", () => {
    const content =
      "---\nname: <script>\n---\n# Heading\n\n$x$ and " +
      String.fromCharCode(96) +
      "$z$" +
      String.fromCharCode(96) +
      "\n\n$$\na+b\n$$\n\n## End";
    const html = render(content);
    expect(html).toContain('<details class="yaml"');
    expect(html).not.toContain("<script>");
    expect(html).toContain('<span class="formula">x</span>');
    expect(html).toContain("<code>$z$</code>");
    expect(html).toContain('data-source-line="8" data-source-end="10"');
    expect(headings(content).map((h) => h.line)).toEqual([4, 12]);
  });
  it("honors soft line breaks and fenced code", () => {
    const html = render("a\nb\n\n~~~ts\nlet a=1;\n~~~");
    expect(html).toContain('data-source-line="2"');
    expect(html).toContain('data-source-line="4" data-source-end="6"');
  });
  it("keeps the same line across a 900px image and roundtrips the anchors", () => {
    const anchors = [
      { line: 3, y: 80 },
      { line: 40, y: 240 },
      { line: 40.999, y: 1140 },
      { line: 41, y: 1160 },
      { line: 65, y: 2200 },
    ];
    expect(Math.floor(locate(anchors, 1050, "y"))).toBe(40);
    expect(locate(anchors, 41, "line")).toBe(1160);
    for (const point of anchors)
      expect(locate(anchors, locate(anchors, point.line, "line"), "y")).toBeCloseTo(point.line);
    expect(locate(anchors, -80, "y")).toBe(3);
    expect(locate(anchors, 5000, "y")).toBe(65);
  });
});
describe("structured text", () => {
  it("keeps quoted delimiters, empty cells, quotes, and multiline records", () => {
    expect(rows('a,b,c\n"x,y","a\nb","a""b"\n,,', ",")).toEqual([
      { start: 1, end: 1, cells: ["a", "b", "c"] },
      { start: 2, end: 3, cells: ["x,y", "a\nb", 'a"b'] },
      { start: 4, end: 4, cells: ["", "", ""] },
    ]);
    expect(rows("a\tb\n1\t2\n", "\t")).toHaveLength(2);
    expect(rows("", ",")).toEqual([]);
  });
  it("preserves comments, exact integers, trailing commas and object key order", () => {
    const input = '// hello\n{"z":9007199254740993001,"a":[1,2,],}';
    const pretty = prettyJson(input, true);
    expect(pretty).toContain("9007199254740993001");
    expect(pretty).toContain("// hello");
    expect(pretty.indexOf('"z"')).toBeLessThan(pretty.indexOf('"a"'));
    expect(() => prettyJson(input, false)).toThrow();
    const root = inspectJson(input, true).root!;
    const parts = segments(input, root, new Set());
    expect(parts.map((p) => input.slice(p.from, p.to)).join("")).toBe(input);
    expect(segments(input, root, new Set([root.offset])).at(-1)?.count).toBe(2);
  });
  it("reports invalid JSON rather than attempting to repair it", () => {
    const input = '{\n "a":\n}';
    expect(inspectJson(input, false).error).toMatch(/第 3 行/);
    expect(() => prettyJson(input, true)).toThrow();
  });
});
describe("commands and themes", () => {
  it("matches literals with escaped punctuation and UTF-16 positions", () => {
    expect(matches("🌙 [] []", "[]")).toEqual([
      { from: 3, to: 5 },
      { from: 6, to: 8 },
    ]);
    expect(matches("aA", "a", true)).toHaveLength(1);
    expect(matches("aA", "a")).toHaveLength(2);
    expect(matches("aA", "")).toHaveLength(0);
    expect(matches("{3} {}", "{3}")).toEqual([{ from: 0, to: 3 }]);
  });
  for (const mac of [true, false])
    it("has unique bindings on " + (mac ? "macOS" : "Windows"), () => {
      const entries = commandList(mac);
      const keys = entries.map((e) => e.keys).filter(Boolean);
      expect(keys).toHaveLength(new Set(keys).size);
      const key = (code: string, other = {}) =>
        resolveKey(entries, { code, metaKey: mac, ctrlKey: !mac, ...other } as KeyboardEvent, mac);
      expect(key("", { metaKey: false, ctrlKey: false })).toBeUndefined();
      expect(key("KeyP", { shiftKey: true })).toBe("palette");
      expect(key("KeyE", { isComposing: true })).toBeUndefined();
      expect(key(mac ? "KeyF" : "KeyH", { altKey: mac })).toBe("replace");
      expect(key("Backslash")).toBe("split");
      expect(fuzzy("dpspc", entries)[0].id).toBe("theme-space");
      expect(fuzzy("极光", entries)[0].id).toBe("theme-aurora");
    });
  it("keeps ten high-contrast palettes, five of them with optional motion", () => {
    expect(themes).toHaveLength(10);
    expect(themes.filter((t) => t.effect)).toHaveLength(5);
    function lum(hex: string) {
      return [0.2126, 0.7152, 0.0722].reduce((l, w, i) => {
        const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
        return l + w * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      }, 0);
    }
    for (const t of themes)
      for (const color of [t.ink, t.accent]) {
        const a = lum(color),
          b = lum(t.paper);
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThan(4.5);
      }
    expect(currentTheme({ ...defaults, mode: "system" }, true).dark).toBe(true);
  });
});
