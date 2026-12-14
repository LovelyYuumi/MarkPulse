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
export type Anchor = { from: number; to: number; line: number };
export function sourceAnchor(text: string, range: Range): Anchor | undefined {
  const el = range.startContainer.parentElement;
  const block =
    el?.closest<HTMLElement>("[data-source-line]") ?? el?.closest<HTMLElement>("pre.literal");
  if (!block) return;
  const line = Number(block.dataset.sourceLine) || 1;
  const end = Number(block.dataset.sourceEnd) || text.split("\n").length;
  const start = text.split("\n", line - 1).reduce((n, s) => n + s.length + 1, 0);
  const part = text
    .slice(start)
    .split("\n", end - line + 1)
    .join("\n");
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
        line: line + part.slice(0, offsets[ordinal]).split("\n").length - 1,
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
  const heading = [...article.querySelectorAll("h1,h2,h3,h4,h5,h6")].find(
    (h) =>
      h.textContent?.trim().toLowerCase().replace(/\s+/g, "-") ===
      hash.toLowerCase().replace(/\s+/g, "-"),
  );
  const target = document.getElementById(hash);
  const node = target && article.contains(target) ? target : heading;
  node?.scrollIntoView({ block: "start" });
  return !!node;
}
