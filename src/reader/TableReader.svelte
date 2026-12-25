<script lang="ts">
  import { onMount } from "svelte";
  import { rows } from "./csv";
  import type { Tab } from "../documents/tab.svelte";
  let { tab, text }: { tab: Tab; text: string } = $props();
  let table = $derived(rows(text, tab.path?.toLowerCase().endsWith(".tsv") ? "\t" : ","));
  let bodyRows = $derived(table.slice(1));
  let width = $derived(table.reduce((n, row) => Math.max(n, row.cells.length), 0));
  let article: HTMLElement;

  const ROW_HEIGHT = 41;
  const OVERSCAN = 40;
  const VIRTUAL_THRESHOLD = 400;

  let scrollTop = $state(0);
  let viewportHeight = $state(700);
  let frame = 0;

  const virtualized = $derived(bodyRows.length > VIRTUAL_THRESHOLD);
  const startIndex = $derived(
    virtualized ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN) : 0,
  );
  const endIndex = $derived(
    virtualized
      ? Math.min(bodyRows.length, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN)
      : bodyRows.length,
  );
  const visibleRows = $derived(virtualized ? bodyRows.slice(startIndex, endIndex) : bodyRows);
  const topSpace = $derived(virtualized ? startIndex * ROW_HEIGHT : 0);
  const bottomSpace = $derived(virtualized ? (bodyRows.length - endIndex) * ROW_HEIGHT : 0);

  function handleScroll() {
    tab.readTop = article.scrollTop;
    if (!virtualized || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      scrollTop = article.scrollTop;
    });
  }

  onMount(() => {
    article.scrollTop = tab.readTop;
    scrollTop = article.scrollTop;
    viewportHeight = article.clientHeight || 700;
    const resize = new ResizeObserver(() => {
      if (article.clientHeight) viewportHeight = article.clientHeight;
    });
    resize.observe(article);
    if (!tab.split) article.focus({ preventScroll: true });
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  });
</script>

<article class="reader grid-reader" tabindex="-1" bind:this={article} onscroll={handleScroll}>
  {#if table.length}
    <table>
      <thead
        ><tr data-source-line="1" data-source-end={table[0].end}
          ><th>#</th>
          {#each Array(width).keys() as i (i)}<th>{table[0].cells[i] ?? ""}</th>{/each}
        </tr></thead
      >
      <tbody>
        {#if topSpace > 0}
          <tr class="spacer" aria-hidden="true"
            ><td colspan={width + 1} style:height={topSpace + "px"}></td></tr
          >
        {/if}
        {#each visibleRows as row, offset (row.start)}
          <tr data-source-line={row.start} data-source-end={row.end}
            ><th>{startIndex + offset + 1}</th>
            {#each row.cells as cell, j (j)}<td>{cell}</td>{/each}
          </tr>
        {/each}
        {#if bottomSpace > 0}
          <tr class="spacer" aria-hidden="true"
            ><td colspan={width + 1} style:height={bottomSpace + "px"}></td></tr
          >
        {/if}
      </tbody>
    </table>
  {:else}<p class="empty">表格为空</p>{/if}
</article>

<style>
  .spacer td {
    padding: 0;
    border: 0;
  }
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
