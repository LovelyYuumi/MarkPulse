import { it, expect } from "vitest";
import { blocker, sessionViews, detail, percent, idle } from "../src/app/update";
import type { Tab } from "../src/documents/tab.svelte";

it("suspends updates for drafts, file conflicts, transfers, writes and active composition", () => {
  const clean = { id: 1, dirty: false };
  expect(blocker([clean])).toBeUndefined();
  for (const pending of [
    { dirty: true },
    { conflict: { missing: true } },
    { saving: true },
    { moving: true },
    { view: { composing: true } },
  ]) {
    const tab = { dirty: false, ...pending, id: 2 };
    expect(blocker([clean, tab])).toBe(tab);
  }
});
it("prepares only navigation metadata and tab identifiers for native ownership checks", () => {
  const tab = {
    id: 7,
    text: "private draft",
    saved: "private",
    query: "word",
    path: "private",
    pinned: true,
    editing: false,
    split: true,
  } as Tab;
  expect(sessionViews([tab], 7, () => ({ line: 12 }))).toEqual([
    { id: 7, active: true, editing: false, pinned: true, split: true, position: { line: 12 } },
  ]);
});
it("shows indeterminate, downloading, verifying and scheduled states", () => {
  const p = { ...idle, version: "1.1.1", phase: "downloading" as const, bytes: 50 };
  expect(percent(p)).toBeUndefined();
  expect(detail({ ...p, total: 100 })).toContain("50%");
  expect(detail({ ...p, total: 50 })).toContain("验证");
  expect(detail({ ...p, phase: "ready", onExit: true })).toContain("退出");
});
