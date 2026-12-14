import type { Position } from "./navigation";
import { documentFormat } from "./format";

export interface Visit {
  path: string;
  accessed: number;
  pinned: boolean;
  position?: Position | null;
}
export interface Recent {
  enabled: boolean;
  days: number;
  system: boolean;
  items: Visit[];
}
export const emptyHistory: Recent = { enabled: true, days: 0, system: false, items: [] };
export function describe(entry: Visit) {
  const parts = entry.path.split(/[\\/]/);
  const name = parts.pop() ?? "";
  const folder = parts.join(" / ").replace(/^ \/ /, "/");
  const { kind, language } = documentFormat(name);
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const alias = {
    markdown: "Markdown 笔记",
    pdf: "PDF 文档",
    text: language === "log" ? "纯文本 日志" : "纯文本",
    code: "代码 配置",
    csv: "表格",
    json: "数据",
  }[kind];
  const tag =
    kind === "markdown"
      ? "MD"
      : ext.length > 0 && ext.length <= 4
        ? ext.toUpperCase()
        : kind === "code"
          ? "CODE"
          : "TXT";
  const pos = entry.position;
  const percent = pos?.percent;
  const progress =
    kind === "pdf" && pos?.page
      ? pos.pages
        ? pos.page + " / " + pos.pages + " 页"
        : "第 " + pos.page + " 页"
      : percent == null
        ? ""
        : percent + "%";
  return {
    ...entry,
    name,
    folder,
    kind,
    tag,
    progress,
    percent,
    ext,
    search: (name + " " + alias + " " + language + " " + ext + " " + entry.path).toLowerCase(),
  };
}
export function ageGroup(entry: Visit, now: number) {
  if (entry.pinned) return "已固定";
  if (!entry.accessed) return "更早";
  function calendar(ms: number) {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }
  const days = (calendar(now) - calendar(entry.accessed * 1000)) / 86400000;
  return days <= 0 ? "今天" : days === 1 ? "昨天" : days < 7 ? "最近 7 天" : "更早";
}
export function shortTime(seconds: number, now: number) {
  if (!seconds) return "早期记录";
  const delta = (now - seconds * 1000) / 60000;
  if (delta < 1) return "刚刚";
  if (delta < 60) return Math.floor(delta) + " 分钟前";
  if (delta < 1440) return Math.floor(delta / 60) + " 小时前";
  const d = new Date(seconds * 1000);
  return (
    (d.getFullYear() === new Date(now).getFullYear() ? "" : d.getFullYear() + "/") +
    (d.getMonth() + 1) +
    "/" +
    d.getDate()
  );
}
function fuzzy(value: string, term: string) {
  let offset = 0;
  for (const letter of term) {
    const i = value.indexOf(letter, offset);
    if (i < 0) return false;
    offset = i + letter.length;
  }
  return true;
}
export function recentRows(items: Visit[], query: string, compact: boolean) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const rows = [...items.filter((v) => v.pinned), ...items.filter((v) => !v.pinned)];
  const files = (compact ? rows.slice(0, 6) : rows).map(describe);
  const extensions = new Set(files.map((row) => row.ext));
  return files.filter((row) =>
    terms.every((term) => {
      const type = term.replace(/^\./, "");
      if (extensions.has(type)) return row.ext === type;
      if (["markdown", "pdf", "json", "csv", "code", "text"].includes(term))
        return row.kind === term;
      return fuzzy(row.search, term);
    }),
  );
}
export function readPercent(
  view: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">,
) {
  const max = view.scrollHeight - view.clientHeight;
  return max > 0 ? Math.max(0, Math.min(100, Math.round((100 * view.scrollTop) / max))) : undefined;
}
