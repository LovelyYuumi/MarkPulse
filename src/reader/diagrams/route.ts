import type { Box, Edge } from "./drawing";

interface Slot {
  node?: Box;
  column: number;
  rank: number;
  width: number;
  depth: number;
  input: Segment[];
  output: Segment[];
}
interface Segment {
  from: Slot;
  to: Slot;
  a: number;
  b: number;
  lane: number;
  label?: { element: SVGElement; width: number; depth: number };
}
interface Point {
  x: number;
  y: number;
}

function path(points: Point[], radius: number) {
  const at = (a: Point, b: Point, r: number) => [
    a.x + Math.sign(b.x - a.x) * r,
    a.y + Math.sign(b.y - a.y) * r,
  ];
  const result: (string | number)[] = ["M", points[0].x, points[0].y];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1],
      p = points[i],
      next = points[i + 1];
    if ((prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y)) continue;
    const r = Math.min(
      radius,
      Math.abs(p.x - prev.x + p.y - prev.y) / 2,
      Math.abs(p.x - next.x + p.y - next.y) / 2,
    );
    if (r) result.push("L", ...at(p, prev, r), "Q", p.x, p.y, ...at(p, next, r));
    else result.push("L", p.x, p.y);
  }
  const end = points[points.length - 1];
  return [...result, "L", end.x, end.y].join(" ");
}
function slot(rank: number, width: number, depth: number, node?: Box): Slot {
  return { node, rank, width, depth, input: [], output: [], column: 0 };
}
function ports(row: Slot[]) {
  for (const s of row) {
    for (const [side, links] of [
      ["a", s.output],
      ["b", s.input],
    ] as const) {
      const neighbor = (link: Segment) => (side === "a" ? link.to : link.from);
      links.sort((a, b) => neighbor(a).column - neighbor(b).column);
      const available = s.width * (s.node?.diamond ? 0.48 : 0.72);
      links.forEach((link, i) => {
        link[side] = s.column + (links.length < 2 ? 0 : available * (i / (links.length - 1) - 0.5));
      });
    }
  }
}
function order(rows: Slot[][]) {
  // Long edges have their own slots, so they cannot cut through intervening nodes.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = rows.length - 2; i >= 0; i--) {
      const next = rows[i + 1];
      const center = (s: Slot) =>
        s.output.reduce((sum, l) => sum + next.indexOf(l.to), 0) / s.output.length;
      rows[i].sort((a, b) => center(a) - center(b));
    }
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1];
      const center = (s: Slot) =>
        s.input.reduce((sum, l) => sum + prev.indexOf(l.from), 0) / s.input.length;
      rows[i].sort((a, b) => center(a) - center(b));
    }
  }
}
function tracks(links: Segment[]) {
  const ends: number[] = [];
  for (const l of links.slice().sort((a, b) => Math.min(a.a, a.b) - Math.min(b.a, b.b))) {
    if (l.a === l.b) continue;
    const lane = ends.findIndex((x) => x + 8 < Math.min(l.a, l.b));
    l.lane = lane < 0 ? ends.length : lane;
    ends[l.lane] = Math.max(l.a, l.b);
  }
  return Math.max(1, ends.length);
}

function labelAt(group: SVGElement | undefined, horizontal: boolean) {
  const rect = group?.querySelector("rect.background");
  if (!group || !rect) return;
  const w = Number(rect.getAttribute("width")) + 8,
    h = Number(rect.getAttribute("height"));
  if (!(w > 8 && h > 0)) return;
  return { element: group, width: horizontal ? h : w, depth: horizontal ? w : h };
}

export function route(
  root: SVGSVGElement,
  nodes: Box[],
  edges: Edge[],
  direction: string,
  radius: number,
) {
  const horizontal = direction === "LR" || direction === "RL";
  const reverse = direction === "BT" || direction === "RL";
  const groups = Array.from(root.querySelectorAll<SVGGElement>("g.node"));
  const lines = Array.from(root.querySelectorAll<SVGPathElement>("path.flowchart-link"));
  const clusters = root.querySelectorAll<SVGGElement>("g.cluster");
  // Retain Mermaid's complete layout for unsupported shapes, nested groups or ambiguous links.
  if (
    nodes.length < 2 ||
    nodes.length > 80 ||
    edges.length === 0 ||
    edges.length !== lines.length ||
    edges.length > 120 ||
    nodes.length !== groups.length ||
    clusters.length > 1 ||
    root.querySelectorAll("g.root").length !== 1 ||
    (clusters.length && horizontal) ||
    root.querySelector(".edgeTerminals,.edge-thickness-invisible") ||
    groups.some((g, i) => !nodes[i].diamond && !g.querySelector(":scope > rect.label-container")) ||
    nodes.some((n) => n.width < 24 || n.height < 20)
  )
    return;
  const slots = nodes.map((n) =>
    slot(0, horizontal ? n.height : n.width, horizontal ? n.width : n.height, n),
  );
  const ids = new Map(slots.map((s) => [s.node!.key, s]));
  if (ids.size !== slots.length) return;
  const links = edges.map((e) => ({ from: ids.get(e.from)!, to: ids.get(e.to)! }));
  const connected = new Set([slots[0]]);
  for (const item of connected)
    for (const { from, to } of links) {
      if (item === from) connected.add(to);
      if (item === to) connected.add(from);
    }
  if (connected.size !== slots.length) return;
  const visited = new Set<Slot>();
  while (visited.size < slots.length) {
    const ready = slots.filter(
      (s) => !visited.has(s) && links.every((l) => l.to !== s || visited.has(l.from)),
    );
    if (!ready.length) return;
    for (const s of ready) {
      visited.add(s);
      for (const l of links) if (l.from === s) l.to.rank = Math.max(l.to.rank, s.rank + 1);
    }
  }
  const last = Math.max(...slots.map((s) => s.rank));
  const rows: Slot[][] = Array.from({ length: last + 1 }, () => []);
  for (const s of slots) {
    if (!links.some((l) => l.from === s)) {
      if (!s.rank) return;
      s.rank = last;
    }
    rows[s.rank].push(s);
  }
  // A group can be redrawn as a band only if it spans complete intermediate ranks.
  const cluster = clusters[0];
  const box = cluster?.querySelector("rect");
  const heading = cluster?.querySelector<SVGGElement>(".cluster-label");
  if (cluster) {
    if (!box || !heading || last < 2) return;
    const x = Number(box.getAttribute("x")),
      y = Number(box.getAttribute("y"));
    const right = x + Number(box.getAttribute("width")),
      bottom = y + Number(box.getAttribute("height"));
    for (const s of slots) {
      const n = s.node!;
      const inside =
        n.x >= x - 1 && n.y >= y - 1 && n.x + n.width <= right + 1 && n.y + n.height <= bottom + 1;
      if (inside !== (s.rank > 0 && s.rank < last)) return;
    }
  }
  const labels = new Map(
    Array.from(root.querySelectorAll<SVGGElement>("g.edgeLabel"), (g) => [
      g.querySelector(".label")?.getAttribute("data-id"),
      g,
    ]),
  );
  const annotatedIds = new Set(lines.map((line) => line.getAttribute("data-id")));
  for (const [id, group] of labels)
    if (group.textContent?.trim() && (!id || !annotatedIds.has(id))) return;
  const chains: Segment[][] = [];
  let count = 0;
  for (const [i, { from, to }] of links.entries()) {
    let anchor = from;
    const chain: Segment[] = [];
    for (let r = from.rank + 1; r <= to.rank; r++) {
      if (++count > 240) return;
      const target = r === to.rank ? to : slot(r, 22, 0);
      if (target !== to) rows[r].push(target);
      const segment: Segment = { from: anchor, to: target, a: 0, b: 0, lane: 0 };
      chain.push(segment);
      anchor.output.push(segment);
      target.input.push(segment);
      anchor = target;
    }
    const label = labels.get(lines[i].getAttribute("data-id"));
    const final = chain[chain.length - 1];
    final.label = labelAt(label, horizontal);
    if (label?.textContent?.trim() && !final.label) return;
    chains.push(chain);
  }
  if (
    slots.some(
      (s) =>
        (Math.max(s.input.length, s.output.length) - 1) * 12 >
        s.width * (s.node?.diamond ? 0.48 : 0.72),
    )
  )
    return;
  order(rows);
  const span = (row: Slot[]) =>
    row.reduce((sum, s) => sum + s.width, 0) + Math.max(0, row.length - 1) * 32;
  const width = Math.max(...rows.map(span));
  const depths = rows.map((row) => Math.max(...row.map((s) => s.depth)));
  for (const row of rows) {
    const extra = (width - span(row)) / row.length;
    let x = 0;
    for (const s of row) {
      s.column = x + (s.width + extra) / 2;
      x += s.width + extra + 32;
    }
  }
  for (const row of rows) ports(row);
  const phase = [depths[0] / 2];
  const turns = new Map<Segment, number>();
  const badges = new Map<SVGElement, Point>();
  const align = (cross: number, along: number) =>
    horizontal ? { x: along, y: cross } : { x: cross, y: along };
  for (let r = 0; r < last; r++) {
    const layer = rows[r].flatMap((s) => s.output);
    for (const l of layer) {
      const canAlign = (s: Slot, x: number, links: Segment[]) => {
        if (!s.node || s.node.diamond || Math.abs(s.column - x) > s.width / 2 - 16) return false;
        return (
          links.length === 1 ||
          (Math.abs(l.a - l.b) < 16 &&
            links.every(
              (other) => other === l || Math.abs(x - (s === l.from ? other.a : other.b)) >= 22,
            ))
        );
      };
      if (canAlign(l.to, l.a, l.to.input)) l.b = l.a;
      else if (canAlign(l.from, l.b, l.from.output)) l.a = l.b;
    }
    const lanes = tracks(layer);
    const annotated = layer.filter((l) => l.label);
    const size = Math.max(0, ...annotated.map((l) => l.label!.depth));
    const before = phase[r] + depths[r] / 2 + (cluster && r === last - 1 ? 20 : 0);
    const positions = (side: "a" | "b") =>
      annotated.every((l) => {
        const margin = l.label!.width / 2;
        return (
          l[side] >= margin &&
          l[side] <= width - margin &&
          layer.every(
            (other) =>
              other === l ||
              Math.abs(other[side] - l[side]) >= margin + (other.label?.width ?? 0) / 2 + 4,
          )
        );
      });
    const atStart = positions("a");
    if (!atStart && (!positions("b") || (cluster && r === 0))) return;
    const space = size ? size + 22 : 0;
    const bendStart = before + 25 + (atStart ? space : 0);
    const bendEnd = bendStart + (lanes - 1) * 13;
    const groupStart = cluster && r === 0;
    const next = bendEnd + 25 + (atStart ? 0 : space) + (groupStart ? 30 : 0);
    phase.push(next + depths[r + 1] / 2);
    for (const l of layer) {
      turns.set(l, bendStart + l.lane * 13);
      if (l.label)
        badges.set(
          l.label.element,
          align(atStart ? l.a : l.b, atStart ? before + 20 + size / 2 : next - 20 - size / 2),
        );
    }
  }
  const height = phase[last] + depths[last] / 2;
  if (!Number.isFinite(width + height) || Math.max(width, height) > 99000) return;
  const position = (p: Point) =>
    reverse ? (horizontal ? { x: height - p.x, y: p.y } : { x: p.x, y: height - p.y }) : p;
  const translate = (p: Point) => "translate(" + p.x + ", " + p.y + ")";
  if (cluster && heading && box) {
    if (reverse || heading.querySelectorAll("tspan.row").length > 1) return;
    const title = heading.textContent?.trim() ?? "";
    const estimate = Array.from(title).reduce((sum, c) => sum + (/[ -~]/.test(c) ? 10 : 17), 0);
    const crossing = rows[0].flatMap((s) => s.output.map((l) => l.b)).sort((a, b) => a - b);
    const limits = [-8, ...crossing, width + 8];
    const gaps = limits
      .slice(1)
      .map((v, i) => ({ start: limits[i], width: v - limits[i] }))
      .sort((a, b) => b.width - a.width);
    if (gaps[0].width < estimate + 16) return;
    const y = phase[1] - depths[1] / 2 - 37;
    const bottom = phase[last - 1] + depths[last - 1] / 2 + 14;
    box.setAttribute("x", "-12");
    box.setAttribute("width", String(width + 24));
    box.setAttribute("y", String(y));
    box.setAttribute("height", String(bottom - y));
    box.setAttribute("rx", "14");
    box.style.fillOpacity = ".45";
    box.style.strokeOpacity = ".35";
    heading.setAttribute(
      "transform",
      translate({ x: gaps[0].start + (gaps[0].width - estimate) / 2, y: y + 6 }),
    );
  }
  slots.forEach((s, i) =>
    groups[i].setAttribute("transform", translate(position(align(s.column, phase[s.rank])))),
  );
  for (const [element, center] of badges)
    element.setAttribute("transform", translate(position(center)));
  chains.forEach((chain, i) => {
    const points: Point[] = [];
    const start = chain[0],
      end = chain[chain.length - 1];
    const inset = (s: Slot, x: number) =>
      s.depth / 2 - (s.node?.diamond ? Math.abs(s.column - x) : 0);
    points.push(
      align(
        start.a,
        phase[start.from.rank] +
          inset(start.from, start.a) +
          (lines[i].hasAttribute("marker-start") ? 5 : 0),
      ),
    );
    for (const l of chain) {
      if (l.a === l.b) continue;
      const y = turns.get(l)!;
      points.push(align(l.a, y), align(l.b, y));
    }
    points.push(
      align(
        end.b,
        phase[end.to.rank] - inset(end.to, end.b) - (lines[i].hasAttribute("marker-end") ? 5 : 0),
      ),
    );
    lines[i].setAttribute("d", path(points.map(position), radius));
    lines[i].removeAttribute("data-points");
  });
  const pad = cluster ? 21 : 10;
  const size = align(width, height);
  root.setAttribute("viewBox", [-pad, -pad, size.x + pad * 2, size.y + pad * 2].join(" "));
}
