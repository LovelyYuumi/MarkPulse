export type Alignment = "none" | "left" | "center" | "right";

export interface TableModel {
  headers: string[];
  alignments: Alignment[];
  rows: string[][];
}

function splitCells(line: string): string[] {
  const trimmed = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  const cells: string[] = [];
  let buf = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && trimmed[i + 1] === "|") {
      buf += "|";
      i++;
    } else if (ch === "|") {
      cells.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  cells.push(buf.trim());
  return cells;
}

function parseAlignment(cell: string): Alignment | null {
  const t = cell.trim();
  if (!/^:?-{2,}:?$/.test(t) && !/^:?-$/.test(t)) return null;
  const left = t.startsWith(":");
  const right = t.endsWith(":");
  if (left && right) return "center";
  if (left) return "left";
  if (right) return "right";
  return "none";
}

function escapeCell(value: string): string {
  return value
    .replace(/\r?\n/g, " ")
    .replace(/(?<!\\)\|/g, "\\|")
    .trim();
}

export function parseTable(source: string): TableModel | null {
  const lines = source
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;
  const headers = splitCells(lines[0]);
  const delimiter = splitCells(lines[1]);
  if (!headers.length || delimiter.length !== headers.length) return null;
  const alignments: Alignment[] = [];
  for (const d of delimiter) {
    const align = parseAlignment(d);
    if (!align) return null;
    alignments.push(align);
  }
  const rows = lines.slice(2).map((line) => {
    const cells = splitCells(line);
    while (cells.length < headers.length) cells.push("");
    return cells.slice(0, headers.length);
  });
  return { headers, alignments, rows };
}

export function serializeTable(model: TableModel): string {
  const colCount = model.headers.length;
  const headerLine = "| " + model.headers.map((h) => escapeCell(h) || " ").join(" | ") + " |";
  const sepLine =
    "| " +
    Array.from({ length: colCount }, (_, i) => {
      const align = model.alignments[i] ?? "none";
      if (align === "center") return ":---:";
      if (align === "left") return ":---";
      if (align === "right") return "---:";
      return "---";
    }).join(" | ") +
    " |";
  const bodyLines = model.rows.map((row) => {
    const normalized = Array.from({ length: colCount }, (_, i) => escapeCell(row[i] ?? ""));
    return "| " + normalized.join(" | ") + " |";
  });
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

export function updateCell(
  model: TableModel,
  rowIdx: number,
  colIdx: number,
  value: string,
): TableModel {
  if (rowIdx === -1) {
    const headers = [...model.headers];
    headers[colIdx] = value;
    return { ...model, headers };
  }
  const rows = model.rows.map((r, i) => {
    if (i !== rowIdx) return r;
    const next = [...r];
    next[colIdx] = value;
    return next;
  });
  return { ...model, rows };
}

export function addRow(model: TableModel): TableModel {
  return {
    ...model,
    rows: [...model.rows, Array.from({ length: model.headers.length }, () => "")],
  };
}

export function addColumn(model: TableModel): TableModel {
  return {
    headers: [...model.headers, "列 " + (model.headers.length + 1)],
    alignments: [...model.alignments, "none"],
    rows: model.rows.map((r) => [...r, ""]),
  };
}

export function removeRow(model: TableModel, rowIdx: number): TableModel {
  return {
    ...model,
    rows: model.rows.filter((_, i) => i !== rowIdx),
  };
}

export function removeColumn(model: TableModel, colIdx: number): TableModel {
  if (model.headers.length <= 1) return model;
  return {
    headers: model.headers.filter((_, i) => i !== colIdx),
    alignments: model.alignments.filter((_, i) => i !== colIdx),
    rows: model.rows.map((r) => r.filter((_, i) => i !== colIdx)),
  };
}
