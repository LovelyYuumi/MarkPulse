import { describe, it, expect } from "vitest";
import { ageGroup, recentRows, shortTime, readPercent, type Visit } from "../src/documents/recent";
import { commandList, resolveKey } from "../src/commands/registry";

describe("recent reading", () => {
  const now = new Date(2026, 11, 14, 0, 5).getTime();
  const item = (path: string, minutes = 0, pinned = false): Visit => ({
    path,
    accessed: now / 1000 - minutes * 60,
    pinned,
  });
  it("uses local calendar days rather than 24-hour buckets", () => {
    expect(ageGroup(item("a"), now)).toBe("今天");
    expect(ageGroup(item("a", 10), now)).toBe("昨天");
    expect(ageGroup(item("a", 1440 * 6), now)).toBe("最近 7 天");
    expect(ageGroup(item("a", 1440 * 7), now)).toBe("更早");
    expect(ageGroup(item("a", 1440 * 9, true), now)).toBe("已固定");
    expect(shortTime(0, now)).toBe("早期记录");
  });
  it("keeps pins above the six most recent slots and finds names, paths and types", () => {
    const items = Array.from({ length: 9 }, (_, i) => item("/home/工作/" + i + ".md"));
    items.push(item("C:\\Books\\北海游记.pdf", 90, true));
    const home = recentRows(items, "", true);
    expect(home).toHaveLength(6);
    expect(home[0].name).toBe("北海游记.pdf");
    for (const q of ["北游", "PDF", "books 北海"]) {
      expect(recentRows(items, q, false).map((x) => x.name)).toEqual(["北海游记.pdf"]);
    }
    expect(recentRows(items, "markdown 工作", false)).toHaveLength(9);
  });
  it("clamps elastic scrolling and displays PDF page counts separately", () => {
    const percent = (scrollTop: number) =>
      readPercent({ scrollTop, clientHeight: 100, scrollHeight: 300 });
    expect([percent(-5), percent(100), percent(215)]).toEqual([0, 50, 100]);
    const rows = recentRows(
      [
        { ...item("a.pdf"), position: { page: 4, pages: 5 } },
        { ...item("b.md"), position: { percent: 86 } },
      ],
      "",
      false,
    );
    expect(rows.map((r) => r.progress)).toEqual(["4 / 5 页", "86%"]);
  });
  it("distinguishes history from replacement and app hiding", () => {
    for (const mac of [true, false]) {
      const entries = commandList(mac);
      const event = { code: "KeyH", ctrlKey: !mac, metaKey: mac, shiftKey: true } as KeyboardEvent;
      expect(resolveKey(entries, event, mac)).toBe("recent");
      expect(resolveKey(entries, { ...event, shiftKey: false } as KeyboardEvent, mac)).toBe(
        mac ? undefined : "replace",
      );
    }
  });
});
