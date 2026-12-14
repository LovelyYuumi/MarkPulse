// @vitest-environment jsdom
import { it, expect } from "vitest";
import { route } from "../src/reader/diagrams/route";
import { normalize } from "../src/reader/diagrams/drawing";
import { themes } from "../src/themes/catalog";

const links = ["AD", "BD", "CE", "DF", "DG", "FH", "FI", "EI"];
function layout(direction: string, group = false, extra: string[] = []) {
  const nodes = Array.from("ABCDEFGHI", (key, i) => ({
    key,
    label: key,
    width: 150,
    height: 48,
    x: (i % 3) * 190 + 10,
    y: Math.floor(i / 3) * 160 + 10,
  }));
  const edges = [...links, ...extra].map(([from, to]) => ({ from, to, path: "M0,0L1,1" }));
  const body = nodes
    .map(
      (n) =>
        '<g class="node" data-id="' +
        n.key +
        '"><rect class="label-container" x="-75" y="-24" width="150" height="48" /></g>',
    )
    .join("");
  const lines = edges
    .map(
      (e) =>
        '<path class="flowchart-link" data-id="L_' +
        e.from +
        "_" +
        e.to +
        '_0" d="' +
        e.path +
        '" marker-end="url(#test)" />',
    )
    .join("");
  const title = group
    ? '<g class="cluster"><rect x="0" y="150" width="600" height="100"/><g class="cluster-label"><text>服务层</text></g></g>'
    : "";
  const svg = new DOMParser()
    .parseFromString(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 500"><g class="root">' +
        title +
        body +
        lines +
        '<g class="edgeLabel"><g class="label" data-id="L_A_D_0"><rect x="-20" y="-10" class="background" width="40" height="20"/><text>入口</text></g></g></g></svg>',
      "image/svg+xml",
    )
    .querySelector("svg")!;
  const original = svg.outerHTML;
  route(svg, nodes, edges, direction, 0);
  return { svg, original };
}
const read = (svg: SVGSVGElement) => normalize(svg, { theme: themes[0], style: "soft" });
it.each(["TD", "BT", "LR", "RL"])(
  "routes %s with axis-aligned segments and correct direction",
  (direction) => {
    const { svg } = layout(direction);
    const { nodes, edges, labels } = read(svg);
    const axis = direction === "LR" || direction === "RL" ? "x" : "y";
    const sign = direction === "BT" || direction === "RL" ? -1 : 1;
    expect(new Set(nodes.slice(0, 3).map((n) => n[axis])).size).toBe(1);
    expect(new Set(nodes.slice(-3).map((n) => n[axis])).size).toBe(1);
    expect((nodes[0][axis] - nodes[8][axis]) * sign).toBeLessThan(0);
    expect(labels[0].x).toBeGreaterThan(0);
    expect(edges).toHaveLength(8);
    for (const edge of edges) {
      const points = edge.path
        .trim()
        .split(/[ML]/)
        .slice(1)
        .map((p) => p.trim().split(/\s+/).map(Number));
      for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1],
          [u, v] = points[i];
        expect(x === u || y === v).toBe(true);
        for (const n of nodes) {
          const overlaps =
            Math.max(x, u) > n.x + 0.01 &&
            Math.min(x, u) < n.x + n.width - 0.01 &&
            Math.max(y, v) > n.y + 0.01 &&
            Math.min(y, v) < n.y + n.height - 0.01;
          expect(overlaps).toBe(false);
        }
      }
    }
  },
);
it("reserves space for a group heading and keeps the group around the middle layers", () => {
  const { svg } = layout("TD", true);
  expect(svg.querySelector(".cluster-label")?.getAttribute("transform")).toContain("translate");
  const group = svg.querySelector(".cluster rect")!;
  const { nodes } = read(svg);
  const top = Number(group.getAttribute("y")),
    bottom = top + Number(group.getAttribute("height"));
  expect(top).toBeGreaterThan(nodes[0].y + nodes[0].height);
  expect(top).toBeLessThan(nodes[3].y - 30);
  expect(bottom).toBeGreaterThan(nodes[5].y + nodes[5].height);
  expect(bottom).toBeLessThan(nodes[6].y);
});
it("leaves cycles and self links unchanged", () => {
  for (const link of ["FA", "EE"]) {
    const { svg, original } = layout("TD", false, [link]);
    expect(svg.outerHTML).toBe(original);
  }
});
