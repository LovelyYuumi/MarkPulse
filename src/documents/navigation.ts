import type { Tab } from "./tab.svelte";
import { sourceLine, measure, locate } from "../sync/scroll";
export interface OpenFile {
  id: number;
  path: string | null;
  name?: string;
}
export interface Position {
  line?: number;
  top?: number;
  page?: number;
  pages?: number;
  percent?: number;
  offset?: number;
  zoom?: number;
  rotation?: number;
  layout?: number;
  sidebar?: boolean;
  bookmarks?: boolean;
}
export function names(files: OpenFile[]) {
  const parts = files.map((f) => f.path?.split(/[\\/]/) ?? [f.name ?? ""]);
  const result = new Map<number, string>();
  for (const [i, file] of files.entries()) {
    const own = parts[i];
    let depth = 1;
    while (
      depth < own.length &&
      parts.some(
        (other, j) =>
          j !== i &&
          other.slice(-depth).join("/").toLowerCase() === own.slice(-depth).join("/").toLowerCase(),
      )
    )
      depth++;
    result.set(file.id, depth > 1 ? own.slice(-depth, -1).join("/") : "");
  }
  return result;
}
export function lineAt(reader: HTMLElement) {
  return locate(measure(reader), reader.scrollTop + Math.min(120, reader.clientHeight * 0.2), "y");
}
export function position(tab: Tab): Position {
  if (tab.isPdf)
    return {
      page: tab.pdfPage,
      pages: tab.pdfCount || tab.knownPages,
      zoom: tab.pdfZoom,
      rotation: tab.rotation,
      layout: tab.layout,
      sidebar: tab.pdfSidebar,
      offset: tab.pdfOffset,
      bookmarks: tab.bookmarks,
    };
  if (tab.view && (tab.format.kind === "markdown" || tab.format.kind === "csv"))
    return { line: sourceLine(tab.view), percent: tab.percent };
  return { top: tab.readTop, line: tab.readLine, percent: tab.percent };
}
export function restore(tab: Tab, pos?: Position) {
  if (!pos) return;
  tab.percent = pos.percent ?? undefined;
  tab.knownPages = pos.pages ?? 0;
  if (tab.isPdf) {
    tab.pdfPage = Math.max(1, pos.page || 1);
    tab.pdfZoom = pos.zoom ?? 0;
    tab.pdfSidebar = pos.sidebar ?? tab.pdfSidebar;
    tab.pdfOffset = pos.offset ?? 0;
    tab.rotation = pos.rotation ?? 0;
    tab.layout = pos.layout ?? 0;
    tab.bookmarks = !!pos.bookmarks;
  } else {
    tab.readTop = Math.max(0, pos.top ?? 0);
    if (pos.line && pos.line > 1 && tab.canSplit) tab.pendingLine = pos.line;
  }
}
let cachedText = "";
let cachedStarts: number[] = [0];

export function lineStarts(text: string) {
  if (text === cachedText) return cachedStarts;
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  cachedText = text;
  cachedStarts = starts;
  return starts;
}

export function lineOffset(text: string, line: number) {
  const starts = lineStarts(text);
  const clamped = Math.max(1, Math.min(starts.length, Math.floor(line)));
  return starts[clamped - 1];
}

export function lineNumberAt(text: string, offset: number) {
  const starts = lineStarts(text);
  let lo = 0,
    hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= offset) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(1, lo);
}

export function slugify(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function uniqueSlug(text: string, seen: Map<string, number>) {
  const base = slugify(text);
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count ? `${base}-${count}` : base;
}

export type Anchor = { from: number; to: number; line: number };
export function sourceAnchor(text: string, range: Range): Anchor | undefined {
  const el = range.startContainer.parentElement;
  const block =
    el?.closest<HTMLElement>("[data-source-line]") ?? el?.closest<HTMLElement>("pre.literal");
  if (!block) return;
  const starts = lineStarts(text);
  const line = Number(block.dataset.sourceLine) || 1;
  const end = Number(block.dataset.sourceEnd) || starts.length;
  const start = lineOffset(text, line);
  const finish = end < starts.length ? starts[end] - 1 : text.length;
  const part = text.slice(start, Math.max(start, finish));
  const token = range.toString();
  if (token && token.length <= 4096) {
    const prior = document.createRange();
    prior.selectNodeContents(block);
    prior.setEnd(range.startContainer, range.startOffset);
    const ordinal = prior.toString().split(token).length - 1;
    const offsets: number[] = [];
    for (let i = part.indexOf(token); i >= 0; i = part.indexOf(token, i + token.length))
      offsets.push(i);
    if (
      offsets.length &&
      offsets.length === (block.textContent ?? "").split(token).length - 1 &&
      offsets[ordinal] != null
    ) {
      const from = start + offsets[ordinal];
      return {
        from,
        to: from + token.length,
        line: lineNumberAt(text, from),
      };
    }
  }
  return { from: start, to: start, line };
}
export function selectedRange(reader: HTMLElement | null) {
  const selection = window.getSelection();
  if (!reader || !selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (reader.contains(range.commonAncestorContainer)) return range;
}
export function anchorForHash(article: HTMLElement, hash: string) {
  const target = document.getElementById(hash);
  if (target && article.contains(target)) {
    target.scrollIntoView({ block: "start" });
    return true;
  }
  const normalized = hash.trim().toLowerCase();
  const slugTarget = slugify(hash);
  const seen = new Map<string, number>();
  const headings = [...article.querySelectorAll("h1,h2,h3,h4,h5,h6")];
  const exact = headings.find((h) => {
    const raw = h.textContent ?? "";
    const slug = uniqueSlug(raw, seen);
    const legacy = raw.trim().toLowerCase().replace(/\s+/g, "-");
    return (
      slug === normalized ||
      legacy === normalized.replace(/\s+/g, "-") ||
      (slugTarget && slug === slugTarget)
    );
  });
  exact?.scrollIntoView({ block: "start" });
  return !!exact;
}
