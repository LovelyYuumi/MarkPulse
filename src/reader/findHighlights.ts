import type { Text } from "@codemirror/state";
import { lowerBound, type Match, type visibleText } from "../commands/find";

type Content = ReturnType<typeof visibleText>;

// Source also contains URLs, markup and collapsed sections. Only pair occurrences
// within an unambiguous source block, never by global result number.
export function previewIndex(content: Content, rendered: Match[], source: Match[], doc: Text) {
  const lookup = new Map<number, number>();
  for (let i = 0; i < rendered.length;) {
    const block = content.blockFor(rendered[i]);
    let end = i + 1;
    while (end < rendered.length && content.blockFor(rendered[end]) === block) end++;
    const first = Number(block?.dataset.sourceLine),
      last = Number(block?.dataset.sourceEnd);
    if (first >= 1 && last >= first && last <= doc.lines) {
      const start = doc.line(first).from,
        stop = doc.line(last).to;
      const j = lowerBound(source.length, (k) => source[k].from < start);
      const next = j + end - i;
      if (source[next - 1]?.to <= stop && (!source[next] || source[next].from > stop)) {
        for (let k = i; k < end; k++) lookup.set(j + k - i, k);
      }
    }
    i = end;
  }
  return lookup;
}

export function highlightReader(reader: HTMLElement, content: Content, hits: Match[]) {
  const rangeAt = (i: number) => content.rangeFor(hits[i]);
  // Bound the number of live DOM ranges on repetitive documents.
  if (hits.length <= 1500 && typeof Highlight !== "undefined" && globalThis.CSS?.highlights) {
    const registry = CSS.highlights;
    const ranges = hits.map(content.rangeFor);
    return {
      select(index: number) {
        registry.set("mp-find", new Highlight(...ranges.filter((_, i) => i !== index)));
        if (ranges[index]) registry.set("mp-current", new Highlight(ranges[index]));
        else registry.delete("mp-current");
      },
      destroy() {
        registry.delete("mp-find");
        registry.delete("mp-current");
      },
    };
  }

  // Older WebViews lack Custom Highlights. Paint only visible rectangles outside
  // the article so copying, selection and Markdown re-rendering stay untouched.
  const layer = document.createElement("div");
  layer.className = "find-overlay";
  document.body.append(layer);
  let current = -1,
    frame = 0;
  function draw() {
    frame = 0;
    const bounds = reader.getBoundingClientRect();
    const marks = document.createDocumentFragment();
    const first = lowerBound(
      hits.length,
      (i) => rangeAt(i).getBoundingClientRect().bottom < bounds.top,
    );
    for (let i = first; i < hits.length; i++) {
      const range = rangeAt(i);
      if (range.getBoundingClientRect().top > bounds.bottom) break;
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height || rect.right < bounds.left || rect.left > bounds.right)
          continue;
        const mark = document.createElement("span");
        if (i === current) mark.className = "find-current";
        mark.style.cssText = `left:${rect.left - bounds.left}px;top:${rect.top - bounds.top}px;width:${rect.width}px;height:${rect.height}px`;
        marks.append(mark);
      }
    }
    layer.style.cssText = `left:${bounds.left}px;top:${bounds.top}px;width:${bounds.width}px;height:${bounds.height}px`;
    layer.replaceChildren(marks);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  const resize = new ResizeObserver(schedule);
  resize.observe(reader);
  if (reader.firstElementChild) resize.observe(reader.firstElementChild);
  reader.addEventListener("scroll", schedule, true);
  return {
    select(index: number) {
      current = index;
      schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      reader.removeEventListener("scroll", schedule, true);
      layer.remove();
    },
  };
}
