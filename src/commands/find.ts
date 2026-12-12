export interface Match {
  from: number;
  to: number;
}
export function matches(text: string, query: string, sensitive = false) {
  if (!query) return [];
  const pattern = new RegExp(query.replace(/[.*+?^$()|[\]\\]/g, "\\$&"), sensitive ? "gu" : "giu");
  return Array.from(text.matchAll(pattern), (m) => ({
    from: m.index!,
    to: m.index! + m[0].length,
  }));
}
export function visibleText(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number }[] = [];
  let node = walker.nextNode(),
    text = "",
    previous: Element | null = null;
  while (node) {
    const parent = node.parentElement;
    if (
      parent &&
      !parent.closest("button,style,script,.katex-mathml,.json-bar,pre[hidden]") &&
      parent.getClientRects().length
    ) {
      const group = parent.closest("p,li,td,th,h1,h2,h3,h4,h5,h6,pre,summary");
      if (group !== previous && text) text += "\n";
      previous = group;
      nodes.push({ node: node as Text, start: text.length });
      text += node.textContent;
    }
    node = walker.nextNode();
  }
  function rangeFor(m: Match) {
    const range = new Range();
    for (const { node, start } of nodes) {
      const end = start + node.length;
      if (m.from >= start && m.from < end) range.setStart(node, m.from - start);
      if (m.to > start && m.to <= end) {
        range.setEnd(node, m.to - start);
        break;
      }
    }
    return range;
  }
  return { text, rangeFor };
}
