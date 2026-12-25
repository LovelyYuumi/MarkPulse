<script lang="ts">
  import { onMount } from "svelte";
  import type { Tab } from "../documents/tab.svelte";
  import { FilePenLine } from "lucide-svelte";
  let {
    tab,
    close,
    rename,
  }: { tab: Tab; close: () => void; rename: (name: string) => Promise<void> } = $props();
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let name = $state(""),
    error = $state("");
  const suffix = (name: string) =>
    name.lastIndexOf(".") > 0 ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
  onMount(() => {
    name = tab.name;
    input.value = name;
    dialog.showModal();
    input.focus();
    input.setSelectionRange(0, name.length - suffix(name).length);
  });
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (tab.saving || !name.trim()) return;
    try {
      if (name !== tab.name) await rename(name);
      close();
    } catch (e) {
      error = String(e);
      input.focus();
    }
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="rename-title"
  oncancel={(e) => {
    e.preventDefault();
    if (!tab.saving) close();
  }}
>
  <form onsubmit={submit}>
    <h2 id="rename-title"><FilePenLine size={18} />重命名文件</h2>
    <input
      bind:this={input}
      aria-label="新文件名"
      bind:value={name}
      required
      spellcheck={false}
      autocomplete="off"
      oninput={() => (error = "")}
      disabled={tab.saving}
    />
    <p class:error={!!error} aria-live="polite">
      {error ||
        (suffix(name) !== suffix(tab.name)
          ? "更改扩展名会切换阅读方式，文件内容保持不变。"
          : tab.dirty
            ? "未保存的修改会保留在当前标签中。"
            : "文件仍保存在原文件夹内。")}
    </p>
    <footer>
      <button type="button" disabled={tab.saving} onclick={close}>取消</button><button
        class="confirm"
        disabled={!name.trim() || tab.saving}
        type="submit">重命名</button
      >
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(400px, 90vw);
    padding: 22px;
    border: 1px solid var(--edge);
    border-radius: 16px;
    background: var(--paper);
    color: var(--ink);
    box-shadow: 0 18px 60px #09173133;
  }
  dialog::backdrop {
    background: #07112742;
  }
  h2 {
    margin: 0 0 18px;
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 16px;
  }
  input {
    width: 100%;
    font: inherit;
    padding: 10px 12px;
    color: inherit;
    background: var(--soft);
    border: 1px solid var(--edge);
    border-radius: 8px;
    outline-color: var(--accent);
  }
  p {
    margin: 10px 0 22px;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  .error {
    color: var(--danger);
  }
  footer {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
  button {
    padding: 8px 16px;
    border-radius: 8px;
    background: var(--soft);
  }
  .confirm {
    background: var(--accent);
    color: var(--paper);
    font-weight: 600;
  }
  .confirm:hover {
    filter: brightness(1.1);
  }
</style>
