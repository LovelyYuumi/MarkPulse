const IGNORE_ATTRS = new Set([
  "data-source-line",
  "data-source-end",
  "data-chart-line",
  "data-chart-title",
]);

function signature(el: Element): string {
  const tag = el.tagName;
  if (tag === "DIV" && el.classList.contains("diagram-host")) {
    return "mermaid:" + (el.getAttribute("data-mermaid-source") ?? "");
  }
  if (tag === "DIV" && el.classList.contains("fence")) {
    const code = el.querySelector("code[data-language]");
    if (code?.getAttribute("data-language")?.toLowerCase() === "mermaid") {
      return "mermaid:" + (code.textContent ?? "");
    }
  }
  // Clone without volatile source-line attributes so shifting lines reuse the node.
  const clone = el.cloneNode(true) as Element;
  for (const attr of IGNORE_ATTRS) clone.removeAttribute(attr);
  for (const child of clone.querySelectorAll(
    "[data-source-line],[data-source-end],[data-chart-line],[data-chart-title]",
  )) {
    for (const attr of IGNORE_ATTRS) child.removeAttribute(attr);
  }
  return tag + ":" + clone.outerHTML;
}

function syncLineAttrs(target: Element, source: Element) {
  for (const attr of IGNORE_ATTRS) {
    const next = source.getAttribute(attr);
    if (next == null) target.removeAttribute(attr);
    else if (target.getAttribute(attr) !== next) target.setAttribute(attr, next);
  }
  // Keep nested anchors accurate for non-diagram blocks (lists, tables, blockquotes).
  if (target.classList.contains("diagram-host") || target.querySelector(".katex")) return;
  const oldLines = target.querySelectorAll("[data-source-line]");
  const newLines = source.querySelectorAll("[data-source-line]");
  if (oldLines.length !== newLines.length) return;
  for (let i = 0; i < oldLines.length; i++) {
    const o = oldLines[i],
      n = newLines[i];
    for (const attr of IGNORE_ATTRS) {
      const next = n.getAttribute(attr);
      if (next == null) o.removeAttribute(attr);
      else if (o.getAttribute(attr) !== next) o.setAttribute(attr, next);
    }
  }
}

export interface PatchHooks {
  onRemove?: (el: Element) => void;
  onMount?: (el: Element) => void;
}

/**
 * Incrementally patch top-level blocks inside `.paper`, preserving unchanged
 * nodes, loaded images, rendered formulas and mounted Mermaid diagram hosts.
 */
export function patchPaper(container: HTMLElement, html: string, hooks: PatchHooks = {}) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const nextNodes = Array.from(template.content.children);
  const nextKeys = nextNodes.map(signature);

  const oldNodes = Array.from(container.children);
  const oldKeys = oldNodes.map(signature);

  let start = 0;
  while (
    start < oldNodes.length &&
    start < nextNodes.length &&
    oldKeys[start] === nextKeys[start]
  ) {
    syncLineAttrs(oldNodes[start], nextNodes[start]);
    start++;
  }

  let oldEnd = oldNodes.length - 1;
  let nextEnd = nextNodes.length - 1;
  while (oldEnd >= start && nextEnd >= start && oldKeys[oldEnd] === nextKeys[nextEnd]) {
    syncLineAttrs(oldNodes[oldEnd], nextNodes[nextEnd]);
    oldEnd--;
    nextEnd--;
  }

  if (start > oldEnd && start > nextEnd) return;

  // Fast path: pure insertion in the middle.
  if (start > oldEnd) {
    const anchor = oldNodes[oldEnd + 1] ?? null;
    for (let i = start; i <= nextEnd; i++) {
      const el = nextNodes[i];
      container.insertBefore(el, anchor);
      hooks.onMount?.(el);
    }
    return;
  }

  // Fast path: pure deletion in the middle.
  if (start > nextEnd) {
    for (let i = start; i <= oldEnd; i++) {
      hooks.onRemove?.(oldNodes[i]);
      oldNodes[i].remove();
    }
    return;
  }

  // Reuse matching blocks inside the changed middle window via key -> queue of nodes.
  const pool = new Map<string, Element[]>();
  for (let i = start; i <= oldEnd; i++) {
    const key = oldKeys[i];
    const bucket = pool.get(key);
    if (bucket) bucket.push(oldNodes[i]);
    else pool.set(key, [oldNodes[i]]);
  }

  const reused = new Set<Element>();
  const finalMiddle: { el: Element; fresh: boolean }[] = [];
  for (let i = start; i <= nextEnd; i++) {
    const key = nextKeys[i];
    const bucket = pool.get(key);
    const existing = bucket?.shift();
    if (existing) {
      syncLineAttrs(existing, nextNodes[i]);
      reused.add(existing);
      finalMiddle.push({ el: existing, fresh: false });
    } else {
      finalMiddle.push({ el: nextNodes[i], fresh: true });
    }
  }

  // Remove unused old middle nodes first so hooks clean up detached diagrams.
  for (let i = start; i <= oldEnd; i++) {
    const node = oldNodes[i];
    if (!reused.has(node)) {
      hooks.onRemove?.(node);
      node.remove();
    }
  }

  // Reconcile middle order right before the unchanged suffix anchor.
  const anchor = oldNodes[oldEnd + 1] ?? null;
  for (const { el, fresh } of finalMiddle) {
    if (fresh) {
      container.insertBefore(el, anchor);
      hooks.onMount?.(el);
    } else {
      // Only move when position actually differs from cursor before anchor.
      if (el.nextSibling !== anchor) container.insertBefore(el, anchor);
    }
  }
}
