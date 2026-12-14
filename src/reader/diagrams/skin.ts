import type { Theme } from "../../themes/catalog";
import type { Edge, Box } from "./drawing";

export function mix(a: string, b: string, t: number) {
  const channels = [1, 3, 5].map((i) =>
    Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t),
  );
  return "#" + channels.map((v) => v.toString(16).padStart(2, "0")).join("");
}
function element<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  tag: K,
  attrs: Record<string, number | string>,
) {
  const node = parent.ownerDocument.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, String(val));
  parent.append(node);
  return node;
}
function paint(el: SVGElement, styles: Record<string, string>) {
  for (const [key, value] of Object.entries(styles)) el.style.setProperty(key, value, "important");
}
function textStyle(el: Element, color: string, weight = "500") {
  for (const t of el.querySelectorAll<SVGElement>("text,tspan"))
    paint(t, { fill: color, "font-weight": weight });
}
function palette(theme: Theme) {
  const { paper, accent, dark } = theme;
  return [
    [mix("#7058f3", accent, dark ? 0.12 : 0.24), mix("#4130b7", accent, dark ? 0.1 : 0.34)],
    ["#03887e", "#005f60"],
    ["#cd7a18", "#994605"],
    ["#d14b77", "#a32b5c"],
  ].map(([light, deep]) => ({
    light,
    deep,
    ink: dark ? mix(light, "#ffffff", 0.58) : deep,
    line: dark ? mix(light, "#ffffff", 0.38) : mix(light, deep, 0.28),
    wash: mix(paper, light, dark ? 0.23 : 0.1),
    border: mix(paper, light, dark ? 0.58 : 0.36),
  }));
}
type Hue = ReturnType<typeof palette>[number];
function gradient(defs: SVGDefsElement, id: string, hue: Hue) {
  const gradient = element(defs, "linearGradient", { id, x1: 0, y1: 0, x2: 1, y2: 1 });
  element(gradient, "stop", { offset: 0, "stop-color": hue.light });
  element(gradient, "stop", { offset: 1, "stop-color": hue.deep });
  return "url(#" + id + ")";
}
function branch(text: string) {
  if (/^(yes|true|ok|是|成功|通过|允许)$/i.test(text)) return 1;
  if (/^(no|false|否|失败|拒绝|取消)$/i.test(text)) return 3;
  return 0;
}
function arrow(defs: SVGDefsElement, id: string, color: string) {
  const m = element(defs, "marker", {
    id,
    viewBox: "0 0 12 12",
    refX: 9,
    refY: 6,
    markerUnits: "userSpaceOnUse",
    markerWidth: 12,
    markerHeight: 12,
    orient: "auto-start-reverse",
  });
  const p = element(m, "path", {
    d: "M5 2.5 L9 6 L5 9.5 M6 6 H9",
  });
  paint(p, {
    fill: "none",
    stroke: color,
    "stroke-width": "1.2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-dasharray": "none",
  });
  return "url(#" + id + ")";
}

function pointArrows(link: SVGPathElement, value: string) {
  if (link.getAttribute("marker-start")?.endsWith("-pointStart)"))
    link.setAttribute("marker-start", value);
  if (link.getAttribute("marker-end")?.endsWith("-pointEnd)"))
    link.setAttribute("marker-end", value);
}
export function technicalArrows(root: SVGSVGElement, theme: Theme) {
  const lines = root.querySelectorAll<SVGPathElement>("path.flowchart-link.edge-thickness-normal");
  if (!lines.length) return;
  const color = mix(theme.paper, theme.ink, 0.74);
  const marker = arrow(element(root, "defs", {}), "mp-technical", color);
  for (const line of lines) {
    if (line.style.stroke) continue;
    paint(line, { stroke: color, "stroke-width": "1.25" });
    pointArrows(line, marker);
  }
}
const glyphs = {
  user: "M16 20v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1 M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M16 4a4 4 0 0 1 0 7 M19 14q3 1 3 6",
  train:
    "M5 14V6q0-3 3-3h8q3 0 3 3v8q0 3-3 3H8q-3 0-3-3ZM5 11h14M12 3v8M8 14h.4M16 14h-.4M9 17l-3 4M15 17l3 4M8 20h8",
  database: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12a8 3 0 1 0 16 0V6M4 12a8 3 0 1 0 16 0",
  layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  start: "M6 5Q6 3 8 4l12 7q2 1 0 2L8 20Q6 21 6 19Z",
  finish: "M5 12l5 5 10-11",
};
function icon(name: string) {
  if (/用户|旅客|顾客|买家|访客|乘客|客户|user|person|passenger|customer/i.test(name))
    return glyphs.user;
  if (/车站|列车|地铁|火车|train|railway/i.test(name)) return glyphs.train;
  if (/数据库|存储|database|sql|^db$/i.test(name)) return glyphs.database;
  return glyphs.layers;
}
function badge(group: Element, x: number, y: number, path: string, size: number) {
  const g = element(group, "g", {
    transform: "translate(" + x + " " + y + ") scale(" + size / 24 + ")",
  });
  const circle = element(g, "circle", { r: 18 });
  paint(circle, { fill: "#ffffff", "fill-opacity": ".19", stroke: "none" });
  const p = element(g, "path", { transform: "translate(-12 -12)", d: path });
  paint(p, {
    fill: path === glyphs.start ? "#ffffff" : "none",
    stroke: "#ffffff",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
}
function sequence(root: SVGSVGElement, defs: SVGDefsElement, colors: Hue[], theme: Theme) {
  const actors = Array.from(root.querySelectorAll<SVGRectElement>("rect.actor-top")).sort(
    (a, b) => Number(a.getAttribute("x")) - Number(b.getAttribute("x")),
  );
  const ids = new Map(actors.map((r, i) => [r.getAttribute("name"), i % colors.length]));
  const arrows = colors.map((c, i) => arrow(defs, "mp-signal-" + i, c.line));
  const fills = colors.map((c, i) => gradient(defs, "mp-actor-" + i, c));
  for (const rect of actors) {
    const group = rect.parentElement!;
    const index = ids.get(rect.getAttribute("name"))!;
    const label = group.querySelector("text");
    const x = Number(rect.getAttribute("x")),
      y = Number(rect.getAttribute("y")),
      width = Number(rect.getAttribute("width")),
      height = Number(rect.getAttribute("height"));
    rect.setAttribute("rx", "16");
    rect.setAttribute("ry", "16");
    paint(rect, { fill: fills[index], stroke: "none" });
    textStyle(group, "#ffffff", "600");
    if (!label || label.querySelectorAll("tspan").length > 1 || !(width > 100 && height >= 48))
      continue;
    const name = label.textContent?.trim() ?? "";
    const estimate = Array.from(name).reduce((s, ch) => s + (/[ -~]/.test(ch) ? 11 : 17), 0);
    if (estimate > width - 70) continue;
    const shift = 22;
    label.setAttribute("transform", "translate(" + shift + " 0)");
    badge(group, x + width / 2 - estimate / 2 - 8, y + height / 2, icon(name), 23);
  }
  // With mirrorActors off, Mermaid extends lifelines past the viewport.
  const [, yMin, , height] = root.getAttribute("viewBox")!.split(/[ ,]+/).map(Number);
  const bottom = yMin + height - 18;
  for (const line of root.querySelectorAll<SVGLineElement>("line.actor-line")) {
    const c = colors[ids.get(line.getAttribute("name")) ?? 0];
    paint(line, {
      stroke: c.border,
      "stroke-width": "1.2",
      "stroke-dasharray": "4 5",
      "stroke-linecap": "round",
    });
    const x = line.getAttribute("x2"),
      y = line.getAttribute("y2");
    if (x && y && Number(y) > bottom && bottom > Number(line.getAttribute("y1"))) {
      line.setAttribute("y2", String(bottom));
      const cap = element(line.parentElement!, "circle", { cx: x, cy: bottom, r: 3 });
      paint(cap, { fill: theme.paper, stroke: c.line, "stroke-width": "1.35" });
    }
  }
  for (const line of root.querySelectorAll<SVGLineElement>("line[data-et=message]")) {
    const i = ids.get(line.getAttribute("data-from")) ?? 0;
    const c = colors[i];
    paint(line, { stroke: c.line, "stroke-width": "1.25", "stroke-linecap": "round" });
    if (line.classList.contains("messageLine1")) paint(line, { "stroke-dasharray": "5 6" });
    const label = line.previousElementSibling;
    if (label?.classList.contains("messageText"))
      paint(label as SVGElement, { fill: c.ink, "font-weight": "500" });
    if (line.getAttribute("marker-start")?.endsWith("-arrowhead)"))
      line.setAttribute("marker-start", arrows[i]);
    if (line.getAttribute("marker-end")?.endsWith("-arrowhead)"))
      line.setAttribute("marker-end", arrows[i]);
    if (line.hasAttribute("marker-start")) continue;
    const dot = element(line.parentElement!, "circle", {
      cx: line.getAttribute("x1")!,
      cy: line.getAttribute("y1")!,
      r: 3,
    });
    paint(dot, { fill: theme.paper, stroke: c.line, "stroke-width": "1.25" });
  }
}

function flow(
  root: SVGSVGElement,
  defs: SVGDefsElement,
  colors: Hue[],
  theme: Theme,
  nodes: Box[],
  edges: Edge[],
) {
  const sources = new Set(edges.map((e) => e.from)),
    targets = new Set(edges.map((e) => e.to));
  const start = gradient(defs, "mp-start", colors[0]),
    end = gradient(defs, "mp-end", colors[1]);
  const incoming = new Map<string, number>();
  const lineColor = mix(theme.paper, mix(theme.ink, colors[0].line, 0.1), 0.64);
  const markers = [lineColor, colors[1].line, colors[2].line, colors[3].line].map((c, i) =>
    arrow(defs, "mp-edge-" + i, c),
  );
  const choices = new Map<string, number>();
  for (const label of root.querySelectorAll<SVGGElement>(".edgeLabel .label[data-id]")) {
    const i = branch(label.textContent?.trim() ?? "");
    if (i) choices.set(label.getAttribute("data-id")!, i);
  }
  const destinations = new Map(edges.map((e) => [e.path, e.to]));
  for (const link of root.querySelectorAll<SVGPathElement>("path.flowchart-link")) {
    const i = choices.get(link.getAttribute("data-id") ?? "") ?? 0;
    const to = destinations.get(link.getAttribute("d") ?? "");
    if (to) incoming.set(to, incoming.has(to) ? 0 : i);
    if (link.style.stroke || !link.classList.contains("edge-thickness-normal")) continue;
    paint(link, {
      stroke: i ? colors[i].line : lineColor,
      "stroke-width": "1.1",
      "stroke-linecap": "round",
    });
    pointArrows(link, markers[i]);
  }
  const keys = new Map(nodes.map((n) => [n.key, n]));
  for (const group of root.querySelectorAll<SVGGElement>("g.node")) {
    const shape = group.querySelector<SVGElement>(":scope > .label-container");
    if (!shape || shape.style.fill || shape.style.stroke || group.classList.length > 2) continue;
    const key =
      group.getAttribute("data-id") ||
      group.id.replace(/^(?:mpgraph\d+-)?flowchart-(.+)-\d+$/, "$1");
    const node = keys.get(key);
    if (!node) continue;
    if (node.diamond) {
      const c = colors[2];
      const side = node.width * Math.SQRT1_2;
      const outline = element(group, "rect", {
        x: -side / 2,
        y: -side / 2,
        width: side,
        height: side,
        rx: Math.min(11, side / 6),
        transform: "rotate(45)",
      });
      shape.replaceWith(outline);
      paint(outline, {
        fill: c.wash,
        stroke: c.border,
        "stroke-width": "1.6",
        "stroke-linejoin": "round",
      });
      textStyle(group, c.ink, "600");
      continue;
    }
    if (shape.tagName !== "rect") continue;
    const first = sources.has(key) && !targets.has(key),
      last = targets.has(key) && !sources.has(key);
    const route = incoming.get(key) ?? 0,
      c = colors[route];
    if (!first && !last) {
      paint(shape, { fill: c.wash, stroke: c.border, "stroke-width": "1.3" });
      textStyle(group, route ? c.ink : mix(theme.ink, c.ink, 0.34));
      continue;
    }
    paint(shape, { fill: first ? start : end, stroke: "none" });
    textStyle(group, "#ffffff", node.width > 175 ? "500" : "600");
    const label = group.querySelector("g.label");
    if (
      !label ||
      label.querySelectorAll("tspan.row").length !== 1 ||
      node.width < 77 ||
      node.height < 42
    )
      continue;
    label.setAttribute("transform", "translate(13 0) " + (label.getAttribute("transform") ?? ""));
    badge(group, -node.width / 2 + 23, 0, first ? glyphs.start : glyphs.finish, 16);
  }
}
export function styleLabels(rect: SVGRectElement, theme: Theme) {
  const color = palette(theme)[branch(rect.parentElement?.textContent?.trim() ?? "")];
  rect.setAttribute("rx", "10");
  rect.setAttribute("ry", "10");
  rect.setAttribute("x", String(Number(rect.getAttribute("x")) - 4));
  rect.setAttribute("width", String(Number(rect.getAttribute("width")) + 8));
  paint(rect, { fill: color.wash, stroke: color.border, "stroke-width": "1" });
  textStyle(rect.parentElement!, color.ink, "600");
}
export function modern(root: SVGSVGElement, theme: Theme, nodes: Box[], edges: Edge[]) {
  const colors = palette(theme);
  if (root.classList.contains("flowchart"))
    flow(root, element(root, "defs", {}), colors, theme, nodes, edges);
  else if (root.getAttribute("aria-roledescription") === "sequence")
    sequence(root, element(root, "defs", {}), colors, theme);
}
