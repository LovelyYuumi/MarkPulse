<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ArrowUp, ArrowDown, X, CaseSensitive, History, Replace } from "lucide-svelte";
  import { matches, visibleText, type Match } from "../commands/find";
  import { sourceAnchor } from "../documents/navigation";
  import type { Tab } from "../documents/tab.svelte";
  let {
    tab,
    replace,
    close,
    showReplace,
    previous,
  }: {
    tab: Tab;
    replace: boolean;
    close: () => void;
    showReplace: () => void;
    previous: string;
  } = $props();
  let replacement = $state(""),
    index = $state(-1);
  let input: HTMLInputElement;
  let hits = $state.raw<Match[]>([]);
  let rangeFor: ReturnType<typeof visibleText>["rangeFor"] | undefined;
  let start:
    | {
        scroller: HTMLElement;
        top: number;
        left: number;
        selection?: { anchor: number; head: number };
      }
    | undefined;
  let confirmed = false;
  let changed = false;
  let mounted = false;
  function capture() {
    const scroller = tab.view?.scrollDOM ?? document.querySelector<HTMLElement>(".reader");
    const selection = tab.view?.state.selection.main;
    if (scroller)
      start = {
        scroller,
        top: scroller.scrollTop,
        left: scroller.scrollLeft,
        selection: selection && { anchor: selection.anchor, head: selection.head },
      };
  }
  export function cancel() {
    if (!confirmed && changed && start?.scroller.isConnected) {
      if (
        tab.view &&
        start.selection &&
        Math.max(start.selection.anchor, start.selection.head) <= tab.view.state.doc.length
      )
        tab.view.dispatch({ selection: start.selection });
      start.scroller.scrollTop = start.top;
      start.scroller.scrollLeft = start.left;
    }
    close();
  }
  function show(n: number, commit = false) {
    if (!hits.length) return;
    if (commit) confirmed = true;
    index = (n + hits.length) % hits.length;
    tab.matchIndex = index;
    const hit = hits[index];
    if (tab.view) {
      tab.view.dispatch({ selection: { anchor: hit.from, head: hit.to }, scrollIntoView: true });
    } else if (rangeFor) {
      const range = rangeFor(hit);
      tab.seek = sourceAnchor(tab.text, range);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const reader = document.querySelector<HTMLElement>(".reader");
      if (reader) {
        const rect = range.getBoundingClientRect(),
          bounds = reader.getBoundingClientRect();
        reader.scrollTop += rect.top - bounds.top - reader.clientHeight * 0.35;
        range.startContainer.parentElement
          ?.closest("td,th,pre")
          ?.scrollIntoView({ block: "nearest", inline: "center" });
      }
    }
  }
  function scan(move = false) {
    if (!mounted) return;
    const content = tab.view ? null : document.querySelector<HTMLElement>(".reader");
    const visible = content && tab.query ? visibleText(content) : null;
    rangeFor = visible?.rangeFor;
    hits = matches(visible?.text ?? tab.text, tab.query, tab.sensitive);
    index = -1;
    if (move) {
      changed = true;
      confirmed = false;
      tab.seek = undefined;
      tab.matchIndex = 0;
      if (!tab.view) window.getSelection()?.removeAllRanges();
      show(0);
    } else if (tab.view && replace && tab.seek) {
      const seek = tab.seek;
      const next = hits.findIndex((h) => h.from === seek.from && h.to === seek.to);
      if (next >= 0) {
        show(next, true);
        tab.seek = undefined;
      }
    }
  }
  function navigate(direction: number) {
    show(
      index === -1
        ? direction < 0
          ? hits.length - 1
          : Math.min(tab.matchIndex, hits.length - 1)
        : index + direction,
      true,
    );
  }
  function change(all = false) {
    const view = tab.view;
    if (!view || !hits.length) return;
    if (!all && index < 0) {
      navigate(1);
      return;
    }
    const list = all ? hits : [hits[index]];
    const end = list[0].from + replacement.length;
    confirmed = true;
    tab.seek = undefined;
    view.dispatch({
      changes: list.map((m) => ({ ...m, insert: replacement })),
      userEvent: "input.replace",
    });
    tick().then(() => {
      scan();
      if (!all)
        show(
          Math.max(
            0,
            hits.findIndex((m) => m.from >= end),
          ),
          true,
        );
    });
  }
  export function focus() {
    input.focus();
    input.select();
  }
  onMount(() => {
    mounted = true;
    capture();
    focus();
    const clicked = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".workspace")) confirmed = true;
    };
    document.addEventListener("pointerdown", clicked);
    return () => {
      mounted = false;
      document.removeEventListener("pointerdown", clicked);
      if (!tab.view) window.getSelection()?.removeAllRanges();
    };
  });
  $effect(() => {
    const current = tab.text,
      view = tab.view;
    if (current || view || replace)
      tick().then(() => {
        if (view && start?.scroller !== view.scrollDOM) capture();
        scan();
      });
    else tick().then(() => scan());
  });
  function keydown(e: KeyboardEvent) {
    if (e.isComposing || e.key !== "Enter") return;
    e.preventDefault();
    if (e.currentTarget === input) navigate(e.shiftKey ? -1 : 1);
    else change();
  }
  function update(e: Event) {
    if (!(e as InputEvent).isComposing) tick().then(() => scan(true));
  }
</script>

<div class="findbar">
  <input
    bind:this={input}
    placeholder="查找"
    aria-label="查找"
    bind:value={tab.query}
    oninput={update}
    oncompositionend={update}
    onkeydown={keydown}
  />
  {#if previous && previous !== tab.query}<button
      aria-label="复用上次查找"
      data-tip="复用上次查找"
      onclick={() => {
        tab.query = previous;
        focus();
        scan(true);
      }}><History size={15} /></button
    >{/if}
  <button
    aria-label="区分大小写"
    aria-pressed={tab.sensitive}
    onclick={() => {
      tab.sensitive = !tab.sensitive;
      scan(true);
    }}><CaseSensitive size={16} /></button
  >
  <small aria-live="polite">{index + 1} / {hits.length}</small>
  <button aria-label="上一处" disabled={!hits.length} onclick={() => navigate(-1)}
    ><ArrowUp size={15} /></button
  >
  <button aria-label="下一处" disabled={!hits.length} onclick={() => navigate(1)}
    ><ArrowDown size={15} /></button
  >
  {#if replace}
    <input placeholder="替换为" aria-label="替换为" bind:value={replacement} onkeydown={keydown} />
    <button disabled={!hits.length} onclick={() => change()}>替换</button>
    <button disabled={!hits.length} onclick={() => change(true)}>全部替换</button>
  {:else}
    <button aria-label="展开替换" data-tip="查找替换" data-command="replace" onclick={showReplace}
      ><Replace size={15} /></button
    >
  {/if}
  <button aria-label="关闭查找" onclick={close}><X size={15} /></button>
</div>

<style>
  .findbar {
    position: absolute;
    z-index: 7;
    top: 6px;
    right: 12px;
    max-width: calc(100% - 24px);
    border: 1px solid var(--edge);
    border-radius: 13px;
    box-shadow: 0 6px 26px #0b183525;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    padding: 6px 9px;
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
