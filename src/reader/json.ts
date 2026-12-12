import {
  parseTree,
  format,
  applyEdits,
  printParseErrorCode,
  type ParseError,
  type Node,
} from "jsonc-parser";

export function inspectJson(text: string, comments: boolean) {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, {
    disallowComments: !comments,
    allowTrailingComma: comments,
  });
  const issue = errors[0];
  if (!issue) return { root, error: "" };
  const lines = text.slice(0, issue.offset).split("\n");
  return {
    root,
    error:
      "第 " +
      lines.length +
      " 行，第 " +
      (lines.at(-1)!.length + 1) +
      " 列 · " +
      printParseErrorCode(issue.error),
  };
}
export function prettyJson(text: string, comments: boolean) {
  const { error } = inspectJson(text, comments);
  if (error) throw new Error(error);
  return applyEdits(text, format(text, undefined, { tabSize: 2, insertSpaces: true, eol: "\n" }));
}
export interface Segment {
  from: number;
  to: number;
  type: string;
  fold?: boolean;
  count?: number;
}
export function segments(text: string, root: Node, folded: Set<number>) {
  const parts: Segment[] = [];
  function walk(n: Node, depth: number) {
    const from = n.offset,
      to = from + n.length;
    if (!n.children || depth > 150) {
      parts.push({
        from,
        to,
        type: n.parent?.type === "property" && n.parent.children?.[0] === n ? "attr" : n.type,
      });
      return;
    }
    const fold = n.type === "object" || n.type === "array";
    if (fold && folded.has(from)) {
      parts.push({ from, to, type: n.type, fold, count: n.children.length });
      return;
    }
    let cursor = from;
    for (const child of n.children) {
      if (child.offset > cursor)
        parts.push({
          from: cursor,
          to: child.offset,
          type: "plain",
          fold: fold && cursor === from,
        });
      walk(child, depth + 1);
      cursor = child.offset + child.length;
    }
    if (cursor < to) parts.push({ from: cursor, to, type: "plain" });
  }
  if (root.offset > 0) parts.push({ from: 0, to: root.offset, type: "comment" });
  walk(root, 0);
  const end = root.offset + root.length;
  if (end < text.length) parts.push({ from: end, to: text.length, type: "comment" });
  return parts;
}
