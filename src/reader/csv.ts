export interface Row {
  start: number;
  end: number;
  cells: string[];
}
export function rows(text: string, separator: string): Row[] {
  const out: Row[] = [];
  let start = 1,
    line = 1,
    quoted = false,
    field = "",
    cells: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"' && !field) quoted = true;
    else if (c === separator) {
      cells.push(field);
      field = "";
    } else if (c === "\n") {
      cells.push(field);
      out.push({ start, end: line, cells });
      start = ++line;
      field = "";
      cells = [];
    } else field += c;
  }
  if ((text && !text.endsWith("\n")) || quoted) {
    cells.push(field);
    out.push({ start, end: line, cells });
  }
  return out;
}
