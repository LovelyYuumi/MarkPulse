import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";
import type { Tab } from "./tab.svelte";

export async function inspectDisk(tab: Tab, manual = false) {
  if (tab.isPdf || !tab.path || tab.saving || tab.moving) return;
  const request = ++tab.checking;
  const path = tab.path;
  const change = await invoke<Tab["conflict"]>("disk_change", { key: tab.id });
  if (request !== tab.checking || tab.path !== path || tab.moving || tab.saving) return;
  if (!change) {
    tab.conflict = undefined;
    return;
  }
  if (
    !manual &&
    change.version === tab.conflict?.version &&
    tab.conflict?.quiet &&
    change.missing === tab.conflict.missing
  )
    return;
  if (change.missing || tab.dirty) {
    tab.conflict = change;
    return;
  }
  await applyExternal(tab, change);
}
export async function applyExternal(tab: Tab, change = tab.conflict) {
  if (!change?.version || tab.moving || tab.saving) return;
  if (tab.dirty) {
    const decision = await message("重新加载将放弃本地修改。是否继续？", {
      title: tab.name,
      kind: "warning",
      buttons: "OkCancel",
    });
    if (decision !== "Ok") return;
  }
  if (tab.saving || tab.moving) return;
  ++tab.checking;
  tab.saving = true;
  const original = tab.text;
  try {
    await invoke("reload_file", { key: tab.id, version: change.version });
    tab.saved = change.text ?? "";
    tab.conflict = undefined;
    if (tab.text !== original) {
      tab.conflict = change;
      return;
    }
    tab.sourceTop = tab.view?.scrollDOM.scrollTop ?? tab.sourceTop;
    tab.seek = undefined;
    tab.pendingCursor = undefined;
    tab.text = tab.saved;
    tab.history = undefined;
    tab.editor = undefined;
    tab.revision++;
  } finally {
    tab.saving = false;
  }
}
