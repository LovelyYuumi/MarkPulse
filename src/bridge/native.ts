import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { message } from "@tauri-apps/plugin-dialog";
import type { Snapshot, Tab } from "../documents/tab.svelte";

export const mac = /Mac/.test(navigator.platform);
export const win = getCurrentWindow();
export const mod = mac ? "⌘" : "Ctrl+";
type Link = {
  anchor?: string;
  from?: number;
  position?: import("../documents/navigation").Position;
};
export type Mail =
  | {
      type:
        | "recent"
        | "updates"
        | "read"
        | "edit"
        | "split"
        | "outline"
        | "focusMode"
        | "larger"
        | "smaller"
        | "reset"
        | "gallery"
        | "find"
        | "replace"
        | "draft"
        | "openFile"
        | "window"
        | "save"
        | "saveAs"
        | "rename"
        | "reveal"
        | "copyPath"
        | "html"
        | "pdf"
        | "close"
        | "closeWindow"
        | "quit"
        | "settings";
    }
  | ({ type: "open"; id: number; file: Snapshot } & Link)
  | { type: "drop"; ids: number[]; x: number; y: number }
  | ({ type: "focus" | "moved" | "cancelMove"; id: number } & Link)
  | { type: "error"; message: string }
  | { type: "receive"; id: number; snapshot: Snapshot };

export async function subscribe(
  consume: (msg: Mail) => Promise<void>,
  error: (e: unknown) => void,
) {
  let queue = Promise.resolve();
  const pull = () => {
    queue = queue
      .then(async () => {
        const items = await invoke<Mail[]>("mail");
        for (const item of items)
          try {
            await consume(item);
          } catch (e) {
            error(e);
          }
      })
      .catch(error);
  };
  const unlisten = await listen("mail", pull);
  pull();
  return unlisten;
}
export function confirmClose(tab: Tab) {
  return message("关闭前要保存对「" + tab.name + "」的更改吗？", {
    title: "MarkPulse",
    kind: "warning",
    buttons: { yes: "保存", no: "不保存", cancel: "取消" },
  });
}
