// @vitest-environment jsdom
import { it, expect, describe } from "vitest";
import { charts, compilePreview } from "../src/reader/render";
import { failure, forExport, normalize, sizing, validate } from "../src/reader/diagrams/drawing";
import { localSvg } from "../src/reader/diagrams/vector";
import { themes } from "../src/themes/catalog";
import { fit, axis, clampScale } from "../src/reader/diagrams/zoom";

function sample() {
  return new DOMParser()
    .parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 720 288">
 <g class="node" id="mpgraph3-flowchart-AA-1" transform="translate(100,70)"><rect x="-80" y="-20" width="160" height="40"/><text>湖岸</text></g>
 <g class="node" data-id="B_test" transform="translate(360,70)"><rect x="-30" y="-20" width="60" height="40"/><text>车站</text></g>
 <path class="flowchart-link" id="mpgraph3-L_AA_B_test_0" d="M180,70L330,70"/></svg>`,
      "image/svg+xml",
    )
    .querySelector("svg")!;
}
describe("diagram design and safety", () => {
  it("supports all theme palettes and preserves the original shapes", () => {
    for (const theme of themes) {
      for (const style of ["soft", "technical", "original"] as const) {
        const d = normalize(sample(), { theme, style });
        expect(d.paper).toBe(style === "original" ? "#ffffff" : theme.paper);
        expect(d.svg.includes('rx="11"')).toBe(style === "soft");
        expect(d.svg.includes('rx="2"')).toBe(style === "technical");
      }
    }
  });
  it("maps translated nodes and their actual graph edges", () => {
    const d = normalize(sample(), { theme: themes[0], style: "soft" });
    expect(d.nodes[0]).toMatchObject({ key: "AA", label: "湖岸", x: 20, y: 50, width: 160 });
    expect(d.edges).toEqual([{ from: "AA", to: "B_test", path: "M180,70L330,70" }]);
  });
  it("preserves the SVG viewBox and applies each export background", async () => {
    const options = { theme: themes[1], style: "soft" as const };
    const drawing = normalize(sample(), options);
    const graph = { drawing, options, source: "", title: "", key: 1 };
    for (const bg of ["theme", "white", "transparent"] as const) {
      const out = await forExport(graph, bg);
      const doc = new DOMParser().parseFromString(out.svg, "image/svg+xml");
      expect(doc.querySelector("parsererror")).toBeNull();
      expect(doc.querySelector("rect")?.getAttribute("fill")).toBe(
        bg === "theme" ? themes[1].paper : bg === "white" ? "#ffffff" : "transparent",
      );
    }
    for (const n of [1, 2, 3]) expect(sizing(drawing, n).width).toBe(720 * n);
    expect(() => sizing({ ...drawing, width: 9000 }, 1)).toThrow(/PNG/);
  });
  it("rejects unsafe sources and invalid dimensions before displaying them", () => {
    for (const s of [
      "",
      "x".repeat(40001),
      "%%{init:{}}%%",
      "flowchart TD\nclick A test",
      "https://example.org",
      "---\nconfig: {}",
      "url(http)",
    ])
      expect(() => validate(s)).toThrow();
    const svg = sample();
    svg.setAttribute("viewBox", "0 0 NaN 20");
    expect(() => normalize(svg, { theme: themes[0], style: "soft" })).toThrow();
    expect(failure(Error("Parse error on line 5: Expecting NODE"), 17).line).toBe(22);
  });
  it("keeps a local illustration inert", async () => {
    const bytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>bad()</script><foreignObject/><rect onclick="bad()"/><image href="https://example.org"/></svg>',
    );
    const blob = localSvg(bytes.buffer);
    const str = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = rej;
      r.readAsText(blob);
    });
    expect(str).toContain("<rect");
    expect(str).not.toMatch(/script|foreignObject|onclick|https:/i);
  });
  it("uses parsed markdown fences for the chart index", () => {
    const text = "# 站点\n\n~~~Mermaid\nflowchart LR\nA-->B\n~~~\n\n```js\n1\n```";
    expect(charts(text)).toEqual([{ line: 3, level: 1, title: "1 · 站点" }]);
    expect(compilePreview(text, true, true).charts).toEqual(charts(text));
  });
  it("keeps fit and minimap bounds consistent when the document is smaller than the viewport", () => {
    expect(fit(844, 644, 400, 300)).toBe(2);
    expect(clampScale(8, 1)).toBe(5);
    expect(clampScale(0.02, 1)).toBe(0.1);
    expect(axis(0, 700, 400)).toEqual({ start: 0, span: 1 });
    expect(axis(220, 400, 800)).toEqual({ start: 0.25, span: 0.5 });
  });
});
