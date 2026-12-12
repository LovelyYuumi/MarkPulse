import type { EditorView } from "@codemirror/view";

export interface Anchor {
  line: number;
  y: number;
}
export function locate(points: Anchor[], value: number, by: "line" | "y") {
  const key = by === "line" ? "y" : "line";
  if (!points.length) return by === "line" ? 0 : 1;
  let lo = 0,
    hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid][by] <= value) lo = mid + 1;
    else hi = mid;
  }
  const before = points[lo - 1],
    after = points[lo];
  if (!before) return after[key];
  if (!after) return before[key];
  const ratio = (value - before[by]) / (after[by] - before[by]);
  return before[key] + ratio * (after[key] - before[key]);
}
export function measure(reader: HTMLElement) {
  const anchors: Anchor[] = [];
  const origin = reader.getBoundingClientRect().top - reader.scrollTop;
  function add(line: number, y: number) {
    const last = anchors.at(-1);
    if (line > 0 && (!last || (line > last.line && y >= last.y))) anchors.push({ line, y });
  }
  for (const block of reader.querySelectorAll<HTMLElement>("[data-source-line]")) {
    if (block.closest(".footnotes") || !block.getClientRects().length) continue;
    const line = Number(block.dataset.sourceLine);
    const rect = block.getBoundingClientRect();
    const top = block.closest("thead") ? 0 : rect.top - origin;
    add(line, top);
    const code = block.classList.contains("fence") ? block.querySelector("code") : null;
    if (code && code.getClientRects().length) {
      const start = code.getBoundingClientRect().top - origin;
      const height = parseFloat(getComputedStyle(code.parentElement!).lineHeight);
      const lines = (code.textContent ?? "").replace(/\n$/, "").split("\n");
      for (let i = 0; i < lines.length; i++) add(line + i + 1, start + i * height);
    }
    if (
      !block.querySelector("[data-source-line]") &&
      !block.matches("li,blockquote") &&
      block.dataset.sourceEnd
    ) {
      // A tall image still occupies a single logical source line.
      const end = Number(block.dataset.sourceEnd);
      if (end >= line) add(end + 0.999, rect.bottom - origin);
    }
  }
  return anchors;
}
function baseline(el: HTMLElement) {
  return Math.min(120, el.clientHeight * 0.2);
}
export function sourceLine(view: EditorView) {
  const y =
    view.scrollDOM.getBoundingClientRect().top + baseline(view.scrollDOM) - view.documentTop;
  const block = view.lineBlockAtHeight(Math.max(0, y));
  return (
    view.state.doc.lineAt(block.from).number +
    Math.max(0, Math.min(0.999, (y - block.top) / Math.max(1, block.height)))
  );
}
function position(view: EditorView, line: number) {
  const row = Math.max(1, Math.min(view.state.doc.lines, Math.floor(line)));
  const block = view.lineBlockAt(view.state.doc.line(row).from);
  return (
    block.top +
    block.height * (line - Math.floor(line)) +
    view.documentPadding.top -
    baseline(view.scrollDOM)
  );
}
// CodeMirror estimates off-screen line heights. Recheck after the destination
// enters its viewport, and cancel immediately when real user input takes over.
const alignments = new WeakMap<EditorView, object>();
function align(view: EditorView, line: number) {
  const token = {};
  alignments.set(view, token);
  view.scrollDOM.scrollTop = position(view, line);
  function measureAgain(attempt: number) {
    view.requestMeasure({
      key: alignments,
      read: (current) => position(current, line),
      write: (top, current) => {
        if (alignments.get(current) !== token || !current.dom.isConnected) return;
        if (Math.abs(current.scrollDOM.scrollTop - top) > 1) current.scrollDOM.scrollTop = top;
        if (attempt < 2)
          requestAnimationFrame(() => {
            if (alignments.get(current) === token && current.dom.isConnected)
              measureAgain(attempt + 1);
          });
      },
    });
  }
  measureAgain(0);
}
export function jump(view: EditorView | undefined, reader: HTMLElement | null, line: number) {
  if (view) align(view, line);
  if (reader) {
    reader.scrollTop = locate(measure(reader), line, "line") - baseline(reader);
    reader.dispatchEvent(new Event("markpulse-jump"));
  }
}

export function synchronize(view: EditorView, reader: HTMLElement) {
  const source = view.scrollDOM;
  let anchors = measure(reader);
  let driver = source;
  let frame = 0,
    dirty = false,
    disposed = false;
  let expected: { target: HTMLElement; top: number } | undefined;
  let guarded = 0;
  function update() {
    frame = 0;
    if (dirty) {
      anchors = measure(reader);
      dirty = false;
    }
    if (!anchors.length) return;
    const origin = driver;
    const target = origin === source ? reader : source;
    let top = 0;
    if (origin.scrollTop > 0) {
      if (origin.scrollTop + origin.clientHeight >= origin.scrollHeight - 1)
        top = target.scrollHeight;
      else if (origin === source)
        top = locate(anchors, sourceLine(view), "line") - baseline(reader);
      else {
        const line = locate(anchors, reader.scrollTop + baseline(reader), "y");
        guarded = performance.now() + 140;
        align(view, line);
        expected = { target: source, top: source.scrollTop };
        return;
      }
    }
    if (Math.abs(top - target.scrollTop) < 1) return;
    target.scrollTop = top;
    expected = { target, top: target.scrollTop };
  }
  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(update);
  }
  function invalidate() {
    dirty = true;
    schedule();
  }
  function take(event: Event) {
    if (event.type !== "scroll") {
      alignments.delete(view);
      guarded = 0;
    }
    driver = event.currentTarget as HTMLElement;
    expected = undefined;
  }
  function scroll(event: Event) {
    const el = event.currentTarget as HTMLElement;
    if (el === source && driver === reader && performance.now() < guarded) return;
    if (expected?.target === el && Math.abs(expected.top - el.scrollTop) < 1.5) return;
    take(event);
    schedule();
  }
  const abort = new AbortController();
  const options = { signal: abort.signal, passive: true };
  for (const el of [source, reader]) {
    el.addEventListener("scroll", scroll, options);
    for (const type of ["wheel", "pointerdown", "touchstart", "keydown"])
      el.addEventListener(type, take, options);
  }
  reader.addEventListener(
    "markpulse-jump",
    () => {
      driver = reader;
      guarded = performance.now() + 140;
      schedule();
    },
    options,
  );
  const resize = new ResizeObserver(invalidate);
  resize.observe(reader);
  resize.observe(source);
  resize.observe(view.contentDOM);
  const observeContent = () => {
    if (reader.firstElementChild) resize.observe(reader.firstElementChild);
  };
  observeContent();
  const mutations = new MutationObserver(() => {
    observeContent();
    invalidate();
  });
  mutations.observe(reader, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open", "hidden"],
  });
  reader.addEventListener("load", invalidate, { capture: true, signal: abort.signal });
  document.fonts.ready.then(invalidate);
  schedule();
  return () => {
    disposed = true;
    alignments.delete(view);
    cancelAnimationFrame(frame);
    abort.abort();
    resize.disconnect();
    mutations.disconnect();
  };
}
