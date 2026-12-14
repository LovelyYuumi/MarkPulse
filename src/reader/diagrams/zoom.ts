export function fit(width: number, height: number, w: number, h: number) {
  return Math.max(0.001, Math.min(5, (width - 44) / w, (height - 44) / h));
}
export function clampScale(next: number, fitScale: number) {
  return Math.max(Math.min(0.1, fitScale), Math.min(5, next));
}
export function axis(scroll: number, viewport: number, content: number) {
  const origin = Math.max(20, (viewport - content) / 2);
  const start = Math.max(0, (scroll - origin) / content),
    end = Math.min(1, (scroll + viewport - origin) / content);
  return { start, span: end - start };
}
