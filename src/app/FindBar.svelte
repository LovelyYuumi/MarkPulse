<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ArrowUp, ArrowDown, X, CaseSensitive } from "lucide-svelte";
  import { matches, visibleText, type Match } from "../commands/find";
  import type { Tab } from "../documents/tab.svelte";
  let {
    tab,
    replace,
    close,
    query = $bindable(""),
  }: { tab: Tab; replace: boolean; close: () => void; query: string } = $props();
  let replacement = $state(""),
    sensitive = $state(false),
    index = $state(0);
  let input: HTMLInputElement;
  let hits = $state.raw<Match[]>([]);
  let rangeFor: ReturnType<typeof visibleText>["rangeFor"] | undefined;
  function show(n: number) {
    if (!hits.length) return;
    index = (n + hits.length) % hits.length;
    const m = hits[index];
    if (tab.view)
      tab.view.dispatch({ selection: { anchor: m.from, head: m.to }, scrollIntoView: true });
    else if (rangeFor) {
      const range = rangeFor(m);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const reader = document.querySelector<HTMLElement>(".reader");
      if (reader) {
        const rect = range.getBoundingClientRect(),
          bounds = reader.getBoundingClientRect();
        reader.scrollTop += rect.top - bounds.top - reader.clientHeight * 0.35;
        const closest = range.startContainer.parentElement?.closest("td,th,pre");
        if (closest) closest.scrollIntoView({ block: "nearest", inline: "center" });
      }
    }
  }
  function search() {
    const content = tab.view ? null : document.querySelector<HTMLElement>(".reader");
    const visible = content && visibleText(content);
    rangeFor = visible?.rangeFor;
    hits = matches(visible?.text ?? tab.text, query, sensitive);
    index = 0;
    if (!tab.view) window.getSelection()?.removeAllRanges();
    show(0);
  }
  function change(all = false) {
    const view = tab.view;
    if (!view || !hits.length) return;
    const list = all ? hits : [hits[index]];
    const end = list[0].from + replacement.length;
    view.dispatch({
      changes: list.map((m) => ({ ...m, insert: replacement })),
      userEvent: "input.replace",
    });
    tick().then(() => {
      search();
      if (!all)
        show(
          Math.max(
            0,
            hits.findIndex((m) => m.from >= end),
          ),
        );
    });
  }
  export function focus() {
    input.focus();
    input.select();
    search();
  }
  onMount(() => {
    focus();
    return () => {
      window.getSelection()?.removeAllRanges();
    };
  });
  $effect(() => {
    const current = tab.text,
      ready = tab.view;
    if (current || ready) tick().then(search);
  });
  function keydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === "Escape") close();
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.currentTarget === input) show(index + (e.shiftKey ? -1 : 1));
      else change();
    }
  }
</script>

<div class="findbar">
  <input
    bind:this={input}
    placeholder="查找"
    aria-label="查找"
    bind:value={query}
    oninput={() => tick().then(search)}
    onkeydown={keydown}
  />
  <button
    aria-label="区分大小写"
    aria-pressed={sensitive}
    onclick={() => {
      sensitive = !sensitive;
      search();
    }}><CaseSensitive size={16} /></button
  >
  <small>{hits.length ? index + 1 : 0} / {hits.length}</small>
  <button aria-label="上一处" onclick={() => show(index - 1)}><ArrowUp size={15} /></button>
  <button aria-label="下一处" onclick={() => show(index + 1)}><ArrowDown size={15} /></button>
  {#if replace}
    <input placeholder="替换为" aria-label="替换为" bind:value={replacement} onkeydown={keydown} />
    <button disabled={!hits.length} onclick={() => change()}>替换</button>
    <button disabled={!hits.length} onclick={() => change(true)}>全部替换</button>
  {/if}
  <button aria-label="关闭查找" onclick={close}><X size={15} /></button>
</div>

<style>
  .findbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    padding: 7px 14px;
    gap: 5px;
    font-size: 13px;
    background: var(--paper);
    border-bottom: 1px solid var(--edge);
  }
  input {
    height: 29px;
    width: 155px;
    background: var(--soft);
    color: inherit;
    border: 1px solid var(--edge);
    padding: 0 9px;
    border-radius: 7px;
    outline-color: var(--accent);
  }
  small {
    color: var(--muted);
    min-width: 40px;
    text-align: center;
  }
  button {
    padding: 6px;
    border-radius: 6px;
  }
  button[aria-pressed="true"] {
    color: var(--accent);
    background: var(--tint);
  }
</style>
