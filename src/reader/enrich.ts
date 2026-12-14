export async function typeset(node: HTMLElement) {
  const [{ default: katex }] = await Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css"),
  ]);
  if (!node.isConnected) return;
  katex.render(node.textContent ?? "", node, {
    displayMode: node.tagName === "DIV",
    throwOnError: false,
    trust: false,
    maxSize: 12,
    maxExpand: 500,
  });
}
