import { route } from "./route";
import { modern, mix, styleLabels, technicalArrows } from "./skin";
import { themeById, type Theme, type ChartStyle } from "../../themes/catalog";

export type Options = { theme: Theme; style: ChartStyle };
export type Box = {
  diamond?: boolean;
  key: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type Edge = { from: string; to: string; path: string };
export type Drawing = {
  svg: string;
  width: number;
  height: number;
  nodes: Box[];
  edges: Edge[];
  labels: Pick<Box, "x" | "y" | "width" | "height">[];
  viewBox: string;
  paper: string;
  url: string;
};
export type Graph = {
  key: number;
  title: string;
  source: string;
  options: Options;
  drawing: Drawing;
};
export type Media = {
  title: string;
  width: number;
  height: number;
  url?: string;
  formula?: HTMLElement;
  graph?: Graph;
};
export type Background = "theme" | "white" | "transparent";

export function validate(source: string) {
  if (source.length > 40000) throw Error("图表超过 40,000 个字符，请拆分后再试。");
  if (!source.trim()) throw Error("图表内容为空。");
  if (
    /%%\s*\{|^\s*---|^\s*click\s|(?:https?:|data:|javascript:|<script|<iframe|@import|url\s*\()/im.test(
      source,
    )
  )
    throw Error("已停用外部资源、自定义指令和交互脚本。");
}
export function failure(e: unknown, fence: number) {
  const detail = e instanceof Error ? e.message : String(e);
  const line = Number(detail.match(/\bline\s+(\d+)/i)?.[1] ?? 1);
  const reason = detail.includes("Expecting")
    ? "请核对括号、引号及连接符。"
    : detail.split("\n")[0].slice(0, 140);
  return { line: fence + line, reason };
}
function offset(el: Element) {
  let x = 0,
    y = 0;
  for (let p: Element | null = el; p && p.tagName !== "svg"; p = p.parentElement) {
    const pair = p.getAttribute("transform")?.match(/translate\(\s*([-.\d]+)[ ,]+([-.\d]+)/);
    if (pair) {
      x += Number(pair[1]);
      y += Number(pair[2]);
    }
  }
  return { x, y };
}
function hitbox(g: Element, i: number): Box | undefined {
  const shape = g.querySelector("rect,circle,ellipse,polygon,path");
  if (!shape) return;
  const n = (k: string) => Number(shape.getAttribute(k) ?? 0);
  const radius = n("r");
  const width = n("width") || 2 * (radius || n("rx")) || 100,
    height = n("height") || 2 * (radius || n("ry")) || 44;
  const origin = offset(shape);
  const x = origin.x + (shape.hasAttribute("x") ? n("x") : -width / 2),
    y = origin.y + (shape.hasAttribute("y") ? n("y") : -height / 2);
  const key =
    g.getAttribute("data-id") ||
    g.id.replace(/^(?:mpgraph\d+-)?flowchart-(.+)-\d+$/, "$1") ||
    String(i);
  const label = g.textContent?.trim().replace(/\s+/g, " ") || key;

  if (shape.tagName === "polygon") {
    const points = shape.getAttribute("points")?.trim().split(/[ ,]+/).map(Number);
    if (points?.length === 8 && points.every(Number.isFinite)) {
      const [x1, y1, x2, y2, x3, y3, x4, y4] = points;
      const size = x2 - x4;
      if (
        x1 === x3 &&
        y2 === y4 &&
        size > 0 &&
        Math.abs(y1 - y3 - size) < 0.01 &&
        Math.abs(x1 - (x2 + x4) / 2) < 0.01 &&
        Math.abs(y2 - (y1 + y3) / 2) < 0.01
      ) {
        return {
          key,
          label,
          x: origin.x + x4,
          y: origin.y + y3,
          width: size,
          height: size,
          diamond: true,
        };
      }
    }
  }
  return { key, label, x, y, width, height };
}
function interactive(root: SVGSVGElement) {
  const nodes = Array.from(root.querySelectorAll("g.node,g.actor, g[data-id]:has(>rect.actor)"))
    .map(hitbox)
    .filter((v): v is Box => !!v);
  const edges: Edge[] = [];
  const keys = new Set(nodes.map((n) => n.key));
  for (const el of root.querySelectorAll("path.flowchart-link")) {
    const path = el.getAttribute("d") ?? "";
    const pair = (el.getAttribute("data-id") || el.id)
      .replace(/^(?:mpgraph\d+-)?L[_-]/, "")
      .replace(/[_-]\d+$/, "");
    let candidate: Edge | undefined;
    for (const i of pair.matchAll(/[_-]/g)) {
      const from = pair.slice(0, i.index),
        to = pair.slice(i.index + 1);
      if (keys.has(from) && keys.has(to)) {
        if (candidate) {
          candidate = undefined;
          break;
        }
        candidate = { from, to, path };
      }
    }
    if (candidate) edges.push(candidate);
  }
  return { nodes, edges };
}
function hex(color: string) {
  const parts = color.match(/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/);
  return parts
    ? "#" +
        parts
          .slice(1)
          .map((v) => Number(v).toString(16).padStart(2, "0"))
          .join("")
    : color;
}
function accentNodes(root: SVGSVGElement, options: Options) {
  const { theme, style } = options;
  if (style === "original") return;
  for (const g of root.querySelectorAll<SVGGElement>("g.node")) {
    const rect = g.querySelector<SVGRectElement>("rect.label-container, :scope > rect");
    if (!rect) continue;
    if (!Number(rect.getAttribute("rx"))) {
      const radius = style === "technical" ? "2" : "11";
      rect.setAttribute("rx", radius);
      rect.setAttribute("ry", radius);
    }
    // Keep the author's hue when a light custom class would glare on a dark sheet.
    const fill = hex(rect.style.fill);
    const stroke = hex(rect.style.stroke);
    if (
      !theme.dark ||
      !/^#[a-f0-9]{6}$/i.test(fill) ||
      ![1, 3, 5].every((i) => parseInt(fill.slice(i, i + 2), 16) > 150)
    )
      continue;
    const hue = /^#[a-f0-9]{6}$/i.test(stroke) ? stroke : fill;
    rect.style.setProperty("fill", mix(theme.paper, hue, 0.22), "important");
    rect.style.setProperty("stroke", mix(hue, theme.ink, 0.18), "important");
    g.querySelectorAll<SVGElement>("text,tspan").forEach((t) =>
      t.style.setProperty("fill", mix(theme.ink, hue, 0.18), "important"),
    );
  }
}
function edgeLabels(root: SVGSVGElement, paper: string, options: Options) {
  const labels = [];
  for (const rect of root.querySelectorAll<SVGRectElement>(".edgeLabel rect.background")) {
    const width = Number(rect.getAttribute("width"));
    const height = Number(rect.getAttribute("height"));
    if (!(width > 0 && height > 0)) continue;
    // Mermaid's translucent background lets the connector run through the text.
    rect.style.setProperty("fill", paper, "important");
    rect.style.setProperty("opacity", "1", "important");
    rect.style.setProperty("fill-opacity", "1", "important");
    rect.style.setProperty("stroke", "none", "important");
    if (options.style === "soft") styleLabels(rect, options.theme);
    const origin = offset(rect);
    labels.push({
      x: origin.x + Number(rect.getAttribute("x")),
      y: origin.y + Number(rect.getAttribute("y")),
      width: Number(rect.getAttribute("width")),
      height,
    });
  }
  return labels;
}
export function normalize(root: SVGSVGElement, options: Options): Drawing {
  const viewBox = root.getAttribute("viewBox") ?? "";
  const values = viewBox.trim().split(/[ ,]+/).map(Number);
  const [, , width, height] = values;
  if (
    values.length !== 4 ||
    !values.every(Number.isFinite) ||
    Math.min(width, height) <= 0 ||
    Math.max(width, height) > 100000
  )
    throw Error("图形尺寸无效或过大，请拆分图表。");
  for (const style of root.querySelectorAll("style")) {
    if (/@import|\\|url\(\s*['"]?[^#'"]/i.test(style.textContent ?? "")) style.remove();
  }
  for (const el of root.querySelectorAll("[style]")) {
    if (/@import|\\|url\s*\(/i.test(el.getAttribute("style") ?? "")) el.removeAttribute("style");
  }
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  root.style.maxWidth = "none";
  root.style.background = "transparent";
  accentNodes(root, options);
  const paper = options.style === "original" ? "#ffffff" : options.theme.paper;
  const labels = edgeLabels(root, paper, options);
  const layout = interactive(root);
  if (options.style === "soft") modern(root, options.theme, layout.nodes, layout.edges);
  if (options.style === "technical") technicalArrows(root, options.theme);
  const svg = new XMLSerializer().serializeToString(root);
  return {
    svg,
    width,
    height,
    viewBox,
    ...layout,
    paper,
    labels,
    url: svgUrl(svg),
  };
}
export function svgUrl(svg: string) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
let id = 0;
async function renderGraph(source: string, options: Options) {
  validate(source);
  const [{ default: mermaid }, { default: purify }] = await Promise.all([
    import("mermaid"),
    import("dompurify"),
  ]);
  const { style, theme } = options;
  const technical = style === "technical",
    original = style === "original";
  const { paper, ink, accent } = theme;
  const border = mix(paper, accent, technical ? 0.9 : 0.43);
  const line = mix(paper, ink, technical ? 0.86 : 0.6);
  // Keep participant names in SVG text. The isolated image deliberately strips foreignObject.
  const sequence = {
    ...(style === "soft"
      ? {
          mirrorActors: false,
          actorMargin: 84,
          messageMargin: 46,
          diagramMarginX: 20,
          diagramMarginY: 44,
        }
      : {}),
    useMaxWidth: true,
    textPlacement: "tspan",
  };
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    htmlLabels: false,
    sequence,
    maxTextSize: 40000,
    maxEdges: 500,
    suppressErrorRendering: true,
    theme: original ? "neutral" : "base",
    flowchart: original
      ? { htmlLabels: false }
      : {
          htmlLabels: false,
          wrappingWidth: 285,
          nodeSpacing: technical ? 36 : 28,
          rankSpacing: technical ? 55 : 49,
          padding: 15,
          curve: technical ? "stepAfter" : "basis",
        },
    ...(original
      ? {}
      : {
          fontFamily:
            "-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif",
          themeVariables: {
            darkMode: theme.dark,
            background: paper,
            fontSize: "16px",
            primaryColor: mix(paper, accent, technical ? 0.045 : 0.09),
            primaryTextColor: ink,
            primaryBorderColor: border,
            secondaryColor: mix(paper, accent, 0.14),
            secondaryTextColor: ink,
            tertiaryColor: mix(paper, ink, 0.04),
            tertiaryTextColor: ink,
            lineColor: line,
            textColor: ink,
            edgeLabelBackground: paper,
            actorTextColor: ink,
            actorBkg: mix(paper, accent, 0.09),
            actorBorder: border,
            signalColor: line,
            signalTextColor: ink,
            noteBkgColor: mix(paper, accent, 0.17),
            noteTextColor: ink,
            clusterBkg: mix(paper, ink, 0.03),
            clusterBorder: border,
          },
          themeCSS:
            ".flowchart-link.edge-thickness-normal {stroke-width:" +
            (technical ? "1.25" : "1.1") +
            "px} .edgeLabel {font-size:14px}",
        }),
  });
  const result = await mermaid.render("mpgraph" + ++id, source);
  const doc = purify.sanitize(result.svg, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: [
      "foreignObject",
      "script",
      "image",
      "a",
      "animate",
      "animateTransform",
      "set",
      "use",
    ],
    FORBID_ATTR: ["href", "xlink:href"],
  });
  const root = doc?.querySelector("svg");
  if (!root) throw Error("未生成有效图表。");
  const direction = source.match(/^\s*(?:graph|flowchart)\s+(TD|TB|BT|LR|RL)\b/im)?.[1];
  if (
    !original &&
    direction &&
    root.classList.contains("flowchart") &&
    !/--->|===+>|-\.\.+->/.test(source)
  ) {
    const { nodes, edges } = interactive(root);
    route(root, nodes, edges, direction.toUpperCase(), technical ? 0 : 8);
  }
  return normalize(root, options);
}
// Mermaid configuration is process-global within a WebView. Serialize initialize and render.
let queue = Promise.resolve();
let lastRender = -Infinity;
export function draw(source: string, options: Options, valid: () => boolean = () => true) {
  const task = queue.then(async () => {
    if (!valid()) throw Error("已取消");
    // A chain of resolved promises can otherwise starve input and paint for an entire batch.
    if (performance.now() - lastRender < 8) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (!valid()) throw Error("已取消");
    }
    try {
      return await renderGraph(source, options);
    } finally {
      lastRender = performance.now();
    }
  });
  queue = task.then(
    () => {},
    () => {},
  );
  return task;
}
export function sizing(chart: Drawing, scale: number) {
  const width = Math.ceil(chart.width * scale),
    height = Math.ceil(chart.height * scale);
  if (width * height > 16000000 || Math.max(width, height) > 8192)
    throw Error("PNG 过大，请降低倍率或保存 SVG。");
  return { width, height };
}
export async function forExport(graph: Graph, background: Background) {
  const light =
    background === "white" && graph.options.theme.dark && graph.options.style !== "original";
  const chart = light
    ? await draw(graph.source, { ...graph.options, theme: themeById("white") })
    : graph.drawing;
  const color =
    background === "transparent" ? "transparent" : background === "white" ? "#ffffff" : chart.paper;
  const svg = chart.svg.replace(
    /<svg\b[^>]*>/,
    (tag) =>
      tag +
      '<rect width="100%" height="100%" x="' +
      chart.viewBox.split(/[ ,]+/)[0] +
      '" y="' +
      chart.viewBox.split(/[ ,]+/)[1] +
      '" fill="' +
      color +
      '"/>',
  );
  return { ...chart, svg, url: svgUrl(svg) };
}
export async function png(chart: Drawing, factor: number) {
  const { width, height } = sizing(chart, factor);
  const img = new Image();
  // Align fractional SVG bounds to the integer pixel grid without a transparent hairline.
  img.src = svgUrl(
    chart.svg.replace(
      /<svg\b[^>]*>/,
      (tag) =>
        tag.replace(/\s+preserveAspectRatio="[^"]*"/, "").slice(0, -1) +
        ' preserveAspectRatio="none">',
    ),
  );
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("无法创建画布");
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error("无法生成 PNG"))), "image/png"),
    );
  } finally {
    canvas.width = canvas.height = 0;
  }
}
