let diagramId = 0;
export async function typeset(node: HTMLElement) {
  const [{ default: katex }] = await Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css"),
  ]);
  if (!node.isConnected) return;
  katex.render(node.textContent ?? "", node, {
    displayMode: node.tagName === "DIV",
    throwOnError: false,
    trust: false,
    maxSize: 12,
    maxExpand: 500,
  });
}

export async function diagram(node: HTMLElement) {
  const source = node.textContent ?? "";
  // Document-supplied configuration, interactive actions and external resources stay disabled.
  if (
    source.length > 40000 ||
    /%%\s*\{|^\s*---|^\s*click\s|(?:https?:|data:|javascript:|<script|<iframe)/im.test(source)
  ) {
    node.title = "图表超出限制或包含外部资源，显示源码";
    return;
  }
  const [{ default: mermaid }, { default: purify }] = await Promise.all([
    import("mermaid"),
    import("dompurify"),
  ]);
  if (!node.isConnected) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    maxTextSize: 40000,
    maxEdges: 500,
    suppressErrorRendering: true,
    theme: "neutral",
  });
  const output = await mermaid.render("mpgraph" + ++diagramId, source);
  if (!node.isConnected) return;
  const svg = purify.sanitize(output.svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["foreignObject", "script", "image", "a", "animate", "set"],
    FORBID_ATTR: ["href", "xlink:href"],
  });
  const img = new Image();
  img.alt = "Mermaid 图表";
  img.className = "diagram";
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  if (node.isConnected) {
    node.closest("pre")?.before(img);
    node.closest("pre")!.hidden = true;
  }
}
