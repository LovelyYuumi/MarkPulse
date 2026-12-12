<script lang="ts">
  import { onMount } from "svelte";
  import { rows } from "./csv";
  import type { Tab } from "../documents/tab.svelte";
  let { tab, text }: { tab: Tab; text: string } = $props();
  let table = $derived(rows(text, tab.path?.toLowerCase().endsWith(".tsv") ? "\t" : ","));
  let width = $derived(table.reduce((n, row) => Math.max(n, row.cells.length), 0));
  let article: HTMLElement;
  onMount(() => {
    article.scrollTop = tab.readTop;
    if (!tab.split) article.focus({ preventScroll: true });
  });
</script>

<article
  class="reader grid-reader"
  tabindex="-1"
  bind:this={article}
  onscroll={() => (tab.readTop = article.scrollTop)}
>
  {#if table.length}
    <table>
      <thead
        ><tr data-source-line="1" data-source-end={table[0].end}
          ><th>#</th>
          {#each Array(width).keys() as i (i)}<th>{table[0].cells[i] ?? ""}</th>{/each}
        </tr></thead
      >
      <tbody>
        {#each table.slice(1) as row, i (row.start)}
          <tr data-source-line={row.start} data-source-end={row.end}
            ><th>{i + 1}</th>
            {#each row.cells as cell, j (j)}<td>{cell}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}<p class="empty">表格为空</p>{/if}
</article>

<style>
  .grid-reader {
    padding: 0 14px 30vh;
    scrollbar-gutter: auto;
    scroll-padding-top: 50px;
  }
  table {
    border-collapse: separate;
    border-spacing: 0;
    width: 100%;
    font-size: calc(var(--size) - 2px);
    text-align: left;
  }
  td,
  th {
    padding: 10px 16px;
    border-bottom: 1px solid var(--edge);
    border-right: 1px solid var(--edge);
    white-space: pre;
    line-height: 1.5;
  }
  th {
    font-weight: 560;
    background: var(--soft);
    color: var(--muted);
  }
  thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    color: var(--ink);
    box-shadow: 0 1px var(--edge);
  }
  th:first-child {
    position: sticky;
    left: 0;
    color: var(--muted);
    text-align: right;
    width: 36px;
    font: 12px var(--mono);
  }
  thead th:first-child {
    z-index: 2;
  }
  tbody tr:hover {
    background: var(--tint);
  }
</style>
