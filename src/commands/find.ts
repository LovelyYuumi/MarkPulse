export interface Match {
  from: number;
  to: number;
}
export function matches(text: string, query: string, sensitive = false) {
  if (!query) return [];
  const pattern = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    sensitive ? "gu" : "giu",
  );
  return Array.from(text.matchAll(pattern), (m) => ({
    from: m.index!,
    to: m.index! + m[0].length,
  }));
}

export function lowerBound(length: number, before: (index: number) => boolean) {
  let lo = 0,
    hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function visibleText(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number; block: HTMLElement | null }[] = [];
  let text = "",
    previous: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (
      !parent ||
      !node.textContent ||
      parent.closest(
        "button,style,script,.katex-mathml,.json-bar,.fence > div:first-child,.grid-reader tr > th:first-child,.empty,[hidden]",
      ) ||
      !parent.getClientRects().length
    )
      continue;
    const group = parent.closest("p,li,td,th,h1,h2,h3,h4,h5,h6,pre,summary");
    if (group !== previous && text) text += "\n";
    previous = group;
    nodes.push({
      node: node as Text,
      start: text.length,
      block: parent.closest("[data-source-line][data-source-end]"),
    });
    text += node.textContent;
  }
  function at(offset: number) {
    return nodes[lowerBound(nodes.length, (i) => nodes[i].start <= offset) - 1];
  }
  function rangeFor(m: Match) {
    const range = document.createRange();
    const first = at(m.from),
      last = at(m.to - 1);
    if (
      first &&
      last &&
      first.node.isConnected &&
      last.node.isConnected &&
      m.from - first.start < first.node.length &&
      m.to - last.start <= last.node.length
    ) {
      range.setStart(first.node, m.from - first.start);
      range.setEnd(last.node, m.to - last.start);
    }
    return range;
  }
  function offsetFor(range: Range) {
    const first = nodes.find((n) => n.node === range.startContainer);
    return first ? first.start + range.startOffset : undefined;
  }
  return { text, rangeFor, offsetFor, blockFor: (m: Match) => at(m.from)?.block };
}
