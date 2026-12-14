<script lang="ts">
  import { FileText, FileSpreadsheet, File, X, Clock3 } from "lucide-svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { documentFormat } from "../documents/format";
  import type { Recent } from "../documents/navigation";
  let { data, report }: { data: Recent; report: (e: unknown) => void } = $props();
</script>

{#if data.enabled && data.items.length}
  <section aria-label="最近打开">
    <div>
      <Clock3 size={14} />最近打开<button
        onclick={() => invoke("change_recents", { clear: true }).catch(report)}
        data-tip="只清除最近记录"
        data-hint="不会删除原文件">清除记录</button
      >
    </div>
    {#each data.items as entry (entry.path)}
      {@const parts = entry.path.split(/[\\/]/)}
      {@const kind = documentFormat(entry.path).kind}
      <div class="recent">
        <button
          class="file"
          data-tip={entry.path}
          onclick={() => invoke("open_recent", { path: entry.path }).catch(report)}
        >
          {#if kind === "pdf"}<File size={17} />{:else if kind === "csv"}<FileSpreadsheet
              size={17}
            />{:else}<FileText size={17} />{/if}
          <span>{parts.at(-1)}</span><small>{parts.slice(-3, -1).join(" / ")}</small>
          {#if kind === "pdf" && entry.position?.page}<small>第 {entry.position.page} 页</small
            >{/if}
        </button>
        <button
          class="icon"
          aria-label={"移除记录 " + parts.at(-1)}
          data-tip="从最近打开中移除"
          onclick={() => invoke("change_recents", { remove: entry.path }).catch(report)}
          ><X size={14} /></button
        >
      </div>
    {/each}
  </section>
{/if}

<style>
  section {
    margin: 32px auto 0;
    text-align: left;
    width: min(436px, 80vw);
    font-size: 13px;
  }
  section > div,
  .file {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }
  section > div:first-child {
    color: var(--muted);
    font-size: 12px;
    padding: 0 10px 8px;
    border-bottom: 1px solid var(--edge);
    margin-bottom: 5px;
  }
  section > div:first-child button {
    margin-left: auto;
    padding: 4px 6px;
    border-radius: 5px;
  }
  .file {
    justify-content: flex-start;
    padding: 10px 8px;
    flex: 1;
    border-radius: 8px;
    font-weight: 510;
  }
  .file span,
  .file small {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  small {
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
    max-width: 44%;
  }
  .file span + small {
    margin-left: auto;
  }
  .recent .icon {
    opacity: 0.55;
  }
  .recent:hover .icon {
    opacity: 1;
  }
</style>
