import purify from "dompurify";
export function localSvg(data: ArrayBuffer) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  const doc = purify.sanitize(text, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: [
      "foreignObject",
      "image",
      "script",
      "a",
      "animate",
      "animateTransform",
      "set",
      "use",
    ],
    FORBID_ATTR: ["href", "xlink:href"],
  });
  const svg = doc?.querySelector("svg");
  if (!svg) throw Error("SVG 图片无效");
  for (const css of svg.querySelectorAll("style")) {
    if (/@import|\\|url\(\s*['"]?[^#'"]/i.test(css.textContent ?? "")) css.remove();
  }
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
}
