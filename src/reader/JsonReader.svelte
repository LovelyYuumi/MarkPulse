<script lang="ts">
  import { SvelteSet } from "svelte/reactivity";
  import { onMount } from "svelte";
  import { inspectJson, segments } from "./json";
  import type { Tab } from "../documents/tab.svelte";
  let { tab, format }: { tab: Tab; format: () => void } = $props();
  let forceTree = $state(false);
  const LARGE_JSON_BYTES = 512 * 1024;
  const isLarge = $derived(tab.text.length > LARGE_JSON_BYTES);
  let data = $derived(
    !forceTree && isLarge
      ? { root: undefined, error: "" }
      : inspectJson(tab.text, tab.format.language === "jsonc"),
  );
  const folded = new SvelteSet<number>();
  let parts = $derived(data.root && !data.error ? segments(tab.text, data.root, folded) : []);
  const rawMode = $derived((isLarge && !forceTree) || parts.length > 40000);
  let article: HTMLElement;
  function toggle(offset: number) {
    if (!folded.delete(offset)) folded.add(offset);
  }
  onMount(() => {
    article.scrollTop = tab.readTop;
    article.focus({ preventScroll: true });
  });
</script>

<article
  class="reader"
  bind:this={article}
  tabindex="-1"
  onscroll={() => (tab.readTop = article.scrollTop)}
>
  <div class="json-bar">
    <span>
      {#if data.error}
        {data.error}
      {:else if rawMode}
        {tab.format.language.toUpperCase()} · 文件较大（{Math.round(tab.text.length / 1024)} KB），已切换高性能直显
      {:else}
        {tab.format.language.toUpperCase()}
      {/if}
    </span>
    {#if rawMode}
      <button onclick={() => (forceTree = true)}>强制展开结构树</button>
    {:else}
      <button disabled={!folded.size} onclick={() => folded.clear()}>全部展开</button>
    {/if}
    <button disabled={!!data.error} onclick={format}>格式化</button>
  </div>
  <pre
    class:literal={rawMode}>{#if data.error || rawMode}{tab.text}{:else}{#each parts as part (part.from)}{#if part.fold}<button
            aria-expanded={part.count == null}
            aria-label="折叠或展开"
            onclick={() => toggle(part.from)}>{part.count == null ? "▾" : "▸"}</button
          >{/if}<span class={"hljs-" + part.type}
          >{part.count == null
            ? tab.text.slice(part.from, part.to)
            : tab.text[part.from] + " … " + part.count + " 项 " + tab.text[part.to - 1]}</span
        >{/each}{/if}</pre>
</article>

<style>
  .json-bar {
    position: sticky;
    top: 0;
    padding: 10px 22px;
    display: flex;
    gap: 12px;
    align-items: center;
    background: var(--paper);
    border-bottom: 1px solid var(--edge);
    font-size: 13px;
    color: var(--muted);
  }
  .json-bar span {
    flex: 1;
  }
  button {
    color: var(--accent);
    border-radius: 5px;
    padding: 4px 8px;
  }
  pre {
    padding: 20px 32px 30vh;
    margin: 0;
    font: calc(var(--size) - 2px)/1.8 var(--mono);
    white-space: pre-wrap;
  }
  pre button {
    padding: 0 4px;
  }
</style>
