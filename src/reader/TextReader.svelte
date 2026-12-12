<script lang="ts">
  import { onMount } from "svelte";
  import type { Tab } from "../documents/tab.svelte";
  let { tab }: { tab: Tab } = $props();
  let article: HTMLElement;
  let markup = $state<string>();
  onMount(() => {
    article.focus({ preventScroll: true });
    article.scrollTop = tab.readTop;
  });
  $effect(() => {
    const language = tab.format.language;
    const text = tab.text;
    let cancelled = false;
    // Plain text is always the fallback, even if a highlighting chunk fails to load.
    markup = undefined;
    if (language === "text" || text.length > 256 * 1024) return;
    import("./highlight")
      .then(async ({ highlight }) => {
        const html = await highlight(text, language);
        if (!cancelled && html !== undefined) markup = html;
      })
      .catch(() => {
        /* The literal text is already visible. */
      });
    return () => {
      cancelled = true;
    };
  });
</script>

<article
  class="reader"
  aria-label="只读文本"
  tabindex="-1"
  bind:this={article}
  onscroll={() => (tab.readTop = article.scrollTop)}
>
  <div class="paper" class:verbatim={tab.format.language !== "text" || tab.format.kind === "csv"}>
    {#if !tab.text}<p class="empty">这份文档还是空的。切换到源码开始写作。</p>{/if}
    <pre class="literal">{#if markup !== undefined}{@html markup}{:else}{tab.text}{/if}</pre>
  </div>
</article>

<style>
  .paper.verbatim {
    width: min(1040px, calc(100% - 64px));
  }
  .paper .literal {
    font: inherit;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    background: transparent;
    margin: 0;
    padding: 0;
    tab-size: 4;
    border-radius: 0;
  }
  .verbatim .literal {
    font: calc(var(--size) - 2px)/1.75 var(--mono);
    white-space: pre;
    overflow-wrap: normal;
  }
</style>
