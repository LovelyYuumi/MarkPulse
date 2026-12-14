import type { Tab } from "../documents/tab.svelte";

// Zero fits the width. Negative one fits an entire page.
export function pdfZoom(tab: Tab, action: string) {
  if (action === "reset") tab.pdfZoom = 1;
  else
    tab.pdfZoom = Math.max(
      0.25,
      Math.min(4, Math.round(tab.pdfScale * (action === "larger" ? 1.2 : 1 / 1.2) * 100) / 100),
    );
}
export function pageScale(
  zoom: number,
  width: number,
  height: number,
  sheet: { width: number; height: number },
) {
  const fitWidth = Math.max(1, width - 32) / sheet.width;
  if (zoom === 0) return fitWidth;
  if (zoom === -1) return Math.min(fitWidth, Math.max(1, height - 32) / sheet.height);
  return zoom;
}

export function pixelRatio(width: number, height: number, ratio: number, thumb: boolean) {
  const budget = thumb ? 100000 : 8000000;
  return Math.min(ratio, 2.5, Math.sqrt(budget / (width * height)), 8192 / Math.max(width, height));
}

export function validPage(page: number, count: number) {
  return Math.max(1, Math.min(Math.round(page) || 1, count));
}
