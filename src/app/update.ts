import type { Tab } from "../documents/tab.svelte";
import type { Position } from "../documents/navigation";
export type Phase =
  "idle" | "available" | "downloading" | "ready" | "preparing" | "installing" | "failed";
export interface Progress {
  revision: number;
  phase: Phase;
  version: string;
  bytes: number;
  total: number | null;
  error: string | null;
  onExit: boolean;
}
export const idle: Progress = {
  revision: 0,
  phase: "idle",
  version: "",
  bytes: 0,
  total: null,
  error: null,
  onExit: false,
};
export function percent(p: Progress) {
  return p.total && p.total > 0 ? Math.min(100, Math.floor((p.bytes * 100) / p.total)) : undefined;
}
export function detail(p: Progress) {
  switch (p.phase) {
    case "available":
      return "可以下载适用于这台电脑的更新。";
    case "downloading": {
      if (!p.total && !p.bytes) return "正在获取更新包…";
      const size = (n: number) => (n / 1048576).toFixed(1);
      if (p.total && p.bytes === p.total) return "正在验证更新包签名…";
      return p.total
        ? "正在下载 · " + size(p.bytes) + " / " + size(p.total) + " MiB · " + percent(p) + "%"
        : "正在下载 · " + size(p.bytes) + " MiB";
    }
    case "ready":
      return p.onExit
        ? "将在退出 MarkPulse 时安装。隐藏到托盘不会触发更新。"
        : "签名验证通过，可以安装。";
    case "preparing":
      return "正在检查所有窗口的未保存内容…";
    case "installing":
      return "正在安装，请勿关闭应用…";
    case "failed":
      return "下载未完成，请重试。";
    default:
      return "";
  }
}
export function blocker<
  T extends {
    dirty: boolean;
    saving?: boolean;
    moving?: boolean;
    conflict?: object;
    view?: { composing: boolean };
  },
>(tabs: T[]) {
  return tabs.find((t) => t.dirty || t.saving || t.moving || t.conflict || t.view?.composing);
}
export function sessionViews(
  tabs: Tab[],
  current: number | undefined,
  capture: (t: Tab) => Position,
) {
  return tabs.map((t) => ({
    id: t.id,
    active: t.id === current,
    editing: t.editing,
    pinned: t.pinned,
    split: t.split,
    position: capture(t),
  }));
}
