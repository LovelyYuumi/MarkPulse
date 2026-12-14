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

  it.each(["soft", "technical"] as const)(
    "uses open reversible %s arrows and preserves explicit styles",
    (style) => {
      const svg = sample();
      svg.classList.add("flowchart");
      const link = svg.querySelector<SVGPathElement>(".flowchart-link")!;
      link.classList.add("edge-thickness-normal");
      link.setAttribute("marker-start", "url(#test-pointStart)");
      link.setAttribute("marker-end", "url(#test-pointEnd)");
      const custom = link.cloneNode() as SVGPathElement;
      custom.style.stroke = "red";
      custom.style.strokeWidth = "4";
      svg.append(custom);
      normalize(svg, { style, theme: themes[0] });
      const marker = svg.querySelector(link.getAttribute("marker-end")!.slice(4, -1))!;
      expect(link.getAttribute("marker-start")).toBe(link.getAttribute("marker-end"));
      expect(marker.getAttribute("orient")).toBe("auto-start-reverse");
      expect(marker.querySelector<SVGPathElement>("path")?.style.fill).toBe("none");
      expect(link.style.strokeWidth).toBe(style === "soft" ? "1.1" : "1.25");
      expect(custom.style.strokeWidth).toBe("4");
      expect(custom.getAttribute("marker-start")).toBe("url(#test-pointStart)");
    },
  );
  it("keeps connector labels opaque, centered and protected from the hover path", () => {
    const svg = sample();
    svg.classList.add("flowchart");
    svg.innerHTML +=
      '<g class="edgeLabel" transform="translate(120,60)"><g class="label" data-id="L_AA_B_test_0"><rect class="background" x="-10" y="-11" width="20" height="22" /><text>是</text></g></g>';
    const d = normalize(svg, { theme: themes[0], style: "soft" });
    expect(d.labels).toEqual([{ x: 106, y: 49, width: 28, height: 22 }]);
    const rect = svg.querySelector<SVGRectElement>(".background")!;
    expect(rect.style.opacity).toBe("1");
    expect(rect.style.fill).not.toBe("transparent");
    expect(rect.getAttribute("rx")).toBe("10");
  });
  it("centers decision hit targets on the diamond and respects author colors", () => {
    const svg = sample();
    svg.classList.add("flowchart");
    svg.innerHTML +=
      '<g class="node" data-id="C" transform="translate(500,80)"><polygon class="label-container" points="50,0 100,-50 50,-100 0,-50" transform="translate(-50,50)"/><text>分支</text></g><g class="node" data-id="D"><rect class="label-container" style="fill:#ffcc99" width="110" height="54"/></g>';
    const d = normalize(svg, { theme: themes[0], style: "soft" });
    expect(d.nodes[2]).toMatchObject({ x: 450, y: 30, width: 100, height: 100, diamond: true });
    expect(svg.querySelector('[data-id="C"] rect')?.getAttribute("transform")).toBe("rotate(45)");
    expect(svg.querySelector<SVGRectElement>('[data-id="D"] rect')?.style.fill).toBe(
      "rgb(255, 204, 153)",
    );
  });
  it("keeps sequence lifelines inside the view and assigns the sender color", () => {
    const svg = sample();
    svg.setAttribute("aria-roledescription", "sequence");
    svg.innerHTML =
      '<line class="actor-line" name="A" x2="80" y1="65" y2="2000"/><g data-id="A"><rect name="A" class="actor actor-top" x="5" y="0" width="150" height="65"/><text>用户</text></g><text class="messageText">查询</text><line data-et="message" data-from="A" marker-end="url(#test-arrowhead)" x1="81" x2="246" y1="130" y2="130"/>';
    normalize(svg, { theme: themes[0], style: "soft" });
    expect(Number(svg.querySelector(".actor-line")?.getAttribute("y2"))).toBeLessThan(280);
    expect(svg.querySelector("line[data-et]")?.getAttribute("marker-end")).toBe(
      "url(#mp-signal-0)",
    );
    expect(svg.querySelector("rect.actor-top")?.getAttribute("rx")).toBe("16");
    expect(svg.querySelector("rect.actor-bottom")).toBeNull();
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
