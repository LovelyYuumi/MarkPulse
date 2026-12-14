import {
  TextLayer,
  type PDFPageProxy,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { pixelRatio } from "./pdf";
import type { Match } from "../commands/find";

export interface Surface {
  page: number;
  scale: number;
  thumb: boolean;
  rotation?: number;
  pdf: PDFDocumentProxy;
  measured: (index: number, page: PDFPageProxy) => void;
  ready: () => void;
}

// The thumbnail rail and the main reader retain pixels only around their viewports.
export function observePages() {
  const changes = new Map<Element, (visible: boolean) => void>();
  const observers = new Map<Element, IntersectionObserver>();
  const counts = new Map<Element, number>();
  function viewport(root: Element) {
    let observer = observers.get(root);
    if (!observer) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) changes.get(entry.target)?.(entry.isIntersecting);
        },
        { root, rootMargin: "320px 0px" },
      );
      observers.set(root, observer);
    }
    counts.set(root, (counts.get(root) ?? 0) + 1);
    return observer;
  }
  return {
    surface(node: HTMLElement, options: Surface) {
      let shown = false,
        generation = 0;
      let render: RenderTask | undefined, layer: TextLayer | undefined;
      let page: PDFPageProxy | undefined;
      const root = node.closest(".pdf-scroll,.pdf-rail")!;
      const observer = viewport(root);
      let timer: ReturnType<typeof setTimeout> | undefined;
      function clear(resizing = false) {
        clearTimeout(timer);
        generation++;
        render?.cancel();
        layer?.cancel();
        render = undefined;
        layer = undefined;
        if (resizing) {
          node.querySelectorAll(".pdf-text,.pdf-hit").forEach((el) => el.remove());
          return;
        }
        page?.cleanup();
        page = undefined;
        node.querySelectorAll("canvas").forEach((canvas) => {
          canvas.width = canvas.height = 0;
        });
        node.replaceChildren();
      }
      async function paint() {
        const token = ++generation;
        const { pdf, thumb, scale, page: number, measured, ready } = options;
        try {
          const sheet = await pdf.getPage(number);
          if (token !== generation) return;
          page = sheet;
          measured(number - 1, sheet);
          const viewport = sheet.getViewport({
            scale,
            rotation: (sheet.rotate + (options.rotation ?? 0)) % 360,
          });
          const { width, height } = viewport;
          const ratio = pixelRatio(width, height, window.devicePixelRatio || 1, thumb);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(width * ratio));
          canvas.height = Math.max(1, Math.floor(height * ratio));
          render = sheet.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
          await render.promise;
          if (token !== generation) return;
          // During live resizing the old canvas scales with the page until its replacement is ready.
          node.replaceChildren(canvas);
          if (thumb) return;
          const container = document.createElement("div");
          container.className = "pdf-text";
          container.style.setProperty("--total-scale-factor", String(scale * sheet.userUnit));
          node.append(container);
          layer = new TextLayer({
            container,
            viewport,
            textContentSource: sheet.streamTextContent(),
          });
          await layer.render();
          if (token === generation) ready();
        } catch {
          if (token === generation && !layer) node.textContent = thumb ? "–" : "此页无法显示";
        }
      }
      changes.set(node, (visible) => {
        if (visible === shown) return;
        shown = visible;
        if (shown) void paint();
        else clear();
      });
      observer.observe(node);
      return {
        update(next: Surface) {
          if (
            next.scale === options.scale &&
            next.rotation === options.rotation &&
            next.page === options.page &&
            next.pdf === options.pdf
          )
            return;
          const resizing = shown && next.pdf === options.pdf && next.page === options.page;
          clear(resizing);
          options = next;
          if (shown) timer = setTimeout(paint, resizing ? 70 : 0);
        },
        destroy() {
          observer.unobserve(node);
          changes.delete(node);
          const remaining = counts.get(root)! - 1;
          if (remaining) counts.set(root, remaining);
          else {
            counts.delete(root);
            observer.disconnect();
            observers.delete(root);
          }
          clear();
        },
      };
    },
    disconnect() {
      for (const observer of observers.values()) observer.disconnect();
      observers.clear();
    },
  };
}

export function highlightHit(sheet: HTMLElement, hit: Match) {
  const layer = sheet.querySelector(".pdf-text");
  if (!layer) return;
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = offset + (node.textContent?.length ?? 0);
    if (offset <= hit.from && hit.from < end) range.setStart(node, hit.from - offset);
    if (offset < hit.to && hit.to <= end) {
      range.setEnd(node, hit.to - offset);
      const origin = sheet.getBoundingClientRect();
      for (const rect of range.getClientRects()) {
        const marker = document.createElement("div");
        marker.className = "pdf-hit";
        marker.style.cssText = `left:${rect.left - origin.left}px;top:${rect.top - origin.top}px;width:${rect.width}px;height:${rect.height}px`;
        sheet.append(marker);
      }
      sheet.querySelector(".pdf-hit")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    offset = end;
  }
}
