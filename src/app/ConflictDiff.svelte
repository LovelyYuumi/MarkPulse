<script lang="ts">
  import { onMount } from "svelte";
  import { X, GitCompareArrows } from "lucide-svelte";
  import { diffLines } from "../documents/diff";

  let {
    name,
    localText,
    diskText,
    keep,
    reload,
    saveAs,
    close,
  }: {
    name: string;
    localText: string;
    diskText: string;
    keep: () => void;
    reload: () => void;
    saveAs: () => void;
    close: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  const result = $derived(diffLines(localText, diskText));
  const added = $derived(result.rows.filter((r) => r.kind === "add").length);
  const removed = $derived(result.rows.filter((r) => r.kind === "del").length);

  onMount(() => {
    dialog.showModal();
  });
</script>

<dialog
  class="diff-dialog"
  bind:this={dialog}
  aria-label="文件差异对比"
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onpointerdown={(e) => {
    if (e.target === dialog) close();
  }}
>
  <header class="diff-head">
    <GitCompareArrows size={18} />
    <div>
      <strong>{name} · 外部改动对比</strong>
      <small>
        <span class="del">−{removed} 本地独有</span>
        <span class="add">+{added} 磁盘新增</span>
        {#if result.truncated}<span>（变更过大，仅显示前 200 行差异）</span>{/if}
      </small>
    </div>
    <button class="icon" aria-label="关闭对比" onclick={close}><X size={17} /></button>
  </header>
  <div class="diff-body">
    {#each result.rows as row, i (i)}
      <div class={"diff-row " + row.kind}>
        <span class="ln">{row.oldLine ?? ""}</span>
        <span class="ln">{row.newLine ?? ""}</span>
        <span class="sig">{row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "}</span>
        <code>{row.text || " "}</code>
      </div>
    {:else}
      <p class="empty">内容没有差异</p>
    {/each}
  </div>
  <footer class="diff-foot">
    <button onclick={keep}>保留本地</button>
    <button onclick={saveAs}>另存为</button>
    <button class="reload" onclick={reload}>重新加载磁盘版本</button>
  </footer>
</dialog>

<style>
  .diff-dialog {
    width: min(860px, 94vw);
    max-height: 86vh;
    padding: 0;
    border: 1px solid var(--edge);
    border-radius: 16px;
    background: var(--paper);
    color: var(--ink);
    box-shadow: 0 22px 72px #05132642;
    overflow: hidden;
  }
  .diff-dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .diff-dialog::backdrop {
    background: #1019264a;
  }
  .diff-head,
  .diff-foot {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 13px 18px;
    background: var(--soft);
  }
  .diff-head {
    border-bottom: 1px solid var(--edge);
  }
  .diff-head div {
    flex: 1;
    min-width: 0;
  }
  .diff-head strong {
    display: block;
    font-size: 14.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .diff-head small {
    display: flex;
    gap: 10px;
    font-size: 12px;
    color: var(--muted);
    margin-top: 2px;
  }
  .diff-head .add {
    color: var(--success);
  }
  .diff-head .del {
    color: var(--danger);
  }
  .diff-body {
    flex: 1;
    min-height: 160px;
    overflow: auto;
    font: 12.5px/1.6 var(--mono);
    padding: 8px 0;
  }
  .diff-row {
    display: grid;
    grid-template-columns: 44px 44px 20px minmax(0, 1fr);
    padding: 0 14px 0 6px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .diff-row.add {
    background: color-mix(in srgb, var(--success) 13%, transparent);
  }
  .diff-row.del {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
  }
  .ln {
    color: var(--muted);
    text-align: right;
    padding-right: 8px;
    user-select: none;
    opacity: 0.7;
    font-variant-numeric: tabular-nums;
  }
  .sig {
    text-align: center;
    user-select: none;
    font-weight: 600;
  }
  .diff-row.add .sig {
    color: var(--success);
  }
  .diff-row.del .sig {
    color: var(--danger);
  }
  .diff-row code {
    font: inherit;
    background: none;
    color: inherit;
    padding: 0;
  }
  .diff-foot {
    justify-content: flex-end;
    border-top: 1px solid var(--edge);
  }
  .diff-foot button {
    padding: 7px 14px;
    border-radius: 8px;
    font-size: 13px;
    border: 1px solid var(--edge);
    background: var(--paper);
  }
  .diff-foot button.reload {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--paper);
    font-weight: 550;
  }
  .empty {
    padding: 32px;
    text-align: center;
    color: var(--muted);
  }
</style>
