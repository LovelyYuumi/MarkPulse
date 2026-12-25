<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    ArrowUp,
    ArrowDown,
    X,
    CaseSensitive,
    WholeWord,
    Regex,
    History,
    Replace,
  } from "lucide-svelte";
  import { findMatches, visibleText, type Match } from "../commands/find";
  import { highlightReader, previewIndex } from "../reader/findHighlights";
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
    index = $state(-1),
    regexError = $state("");
  let input: HTMLInputElement;
  let hits = $state.raw<Match[]>([]);
  let reader: HTMLElement | null = null;
  let content: ReturnType<typeof visibleText> | undefined;
  let paint: ReturnType<typeof highlightReader> | undefined;
  let pairs: Map<number, number> | undefined;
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
  let pendingScanFrame = 0;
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
  function show(n: number, move: boolean) {
    if (!mounted) return;
    index = n;
    tab.matchIndex = Math.max(0, index);
    tab.markMatches?.(hits, index, move);
    paint?.select(tab.view ? (pairs?.get(index) ?? -1) : index);
    if (!move || index < 0 || tab.view || !content || !reader) return;
    const range = content.rangeFor(hits[index]);
    tab.seek = sourceAnchor(tab.text, range);
    const rect = range.getBoundingClientRect(),
      bounds = reader.getBoundingClientRect();
    reader.scrollTop += rect.top - bounds.top - reader.clientHeight * 0.35;
    const pre = range.startContainer.parentElement?.closest("pre");
    const horizontal = pre && pre.scrollWidth > pre.clientWidth ? pre : reader;
    const box = horizontal.getBoundingClientRect();
    if (rect.left < box.left || rect.right > box.right)
      horizontal.scrollLeft += rect.left - box.left - (horizontal.clientWidth - rect.width) / 2;
  }
  function scheduleScan() {
    if (pendingScanFrame || !mounted) return;
    pendingScanFrame = requestAnimationFrame(() => {
      pendingScanFrame = 0;
      scan();
    });
  }
  function scan(move = false) {
    if (!mounted) return;
    if (pendingScanFrame) {
      cancelAnimationFrame(pendingScanFrame);
      pendingScanFrame = 0;
    }
    paint?.destroy();
    paint = undefined;
    pairs = undefined;
    regexError = "";
    const next = document.querySelector<HTMLElement>(".reader");
    if (reader !== next) {
      reader = next;
      content = undefined;
    }
    const opts = { wholeWord: tab.wholeWord, regex: tab.regex };
    if (reader && tab.query) content ??= visibleText(reader);
    const renderedResult = content
      ? findMatches(content.text, tab.query, tab.sensitive, opts)
      : { hits: [] as Match[] };
    const sourceResult = tab.view
      ? findMatches(tab.text, tab.query, tab.sensitive, opts)
      : renderedResult;
    const rendered = renderedResult.hits;
    hits = sourceResult.hits;
    regexError = sourceResult.error ?? renderedResult.error ?? "";
    if (reader && content && rendered.length) {
      paint = highlightReader(reader, content, rendered);
      if (tab.view) pairs = previewIndex(content, rendered, hits, tab.view.state.doc);
    }
    let target = Math.min(tab.matchIndex, hits.length - 1);
    if (move) {
      changed = true;
      confirmed = false;
      tab.seek = undefined;
      target = 0;
    } else if (tab.view && replace && tab.seek) {
      const seek = tab.seek;
      const found = hits.findIndex((h) => h.from === seek.from && h.to === seek.to);
      // A phrase can cross Markdown delimiters and be absent from this source block.
      target = found;
      if (found >= 0) {
        move = confirmed = true;
        tab.seek = undefined;
      }
    }
    if (seed !== undefined && hits.length && !move) {
      const offset = typeof seed === "number" ? seed : content?.offsetFor(seed);
      const picked = hits.findIndex((h) => h.from === offset);
      if (picked >= 0) target = picked;
    }
    seed = undefined;
    show(hits.length ? target : -1, move);
  }
  function navigate(direction: number) {
    if (!hits.length) return;
    confirmed = true;
    tab.seek = undefined;
    const next = index < 0 && direction < 0 ? -1 : index + direction;
    show((next + hits.length) % hits.length, true);
  }
  function change(all = false) {
    const view = tab.view;
    if (!view || !hits.length || index < 0) return;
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
      if (!all && hits.length)
        show(
          Math.max(
            0,
            hits.findIndex((m) => m.from >= end),
          ),
          true,
        );
    });
  }
  let seed: Range | number | undefined;
  export function focus(selection?: Range | number) {
    if (selection !== undefined) seed = selection;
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
    // Async syntax highlighting and split previews replace text nodes after input.
    const observer = new MutationObserver((records) => {
      if (records.some(({ target }) => target === container)) observeReader();
      content = undefined;
      if (tab.query) scheduleScan();
    });
    const container = document.querySelector(".document");
    function observeReader() {
      observer.disconnect();
      if (!container) return;
      observer.observe(container, { childList: true });
      const article = container.querySelector(".reader");
      if (article)
        observer.observe(article, {
          childList: true,
          subtree: true,
          characterData: true,
          attributeFilter: ["open", "hidden"],
        });
    }
    observeReader();
    return () => {
      mounted = false;
      document.removeEventListener("pointerdown", clicked);
      observer.disconnect();
      cancelAnimationFrame(pendingScanFrame);
      paint?.destroy();
      tab.markMatches?.([], -1, false);
    };
  });
  $effect(() => {
    const text = tab.text,
      view = tab.view;
    tick().then(() => {
      if (!mounted || text !== tab.text || view !== tab.view) return;
      if (view && start?.scroller !== view.scrollDOM) capture();
      scheduleScan();
    });
  });
  function keydown(e: KeyboardEvent) {
    if (e.isComposing || e.key !== "Enter") return;
    e.preventDefault();
    if (e.currentTarget === input) navigate(e.shiftKey ? -1 : 1);
    else change();
  }
  function update(e: Event) {
    if ((e as InputEvent).isComposing) return;
    tab.query = input.value;
    scan(true);
  }
</script>

<div class="findbar">
  <input
    bind:this={input}
    placeholder={tab.regex ? "查找（正则）" : "查找"}
    aria-label="查找"
    value={tab.query}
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
    data-tip="区分大小写"
    aria-pressed={tab.sensitive}
    onclick={() => {
      tab.sensitive = !tab.sensitive;
      scan(true);
    }}><CaseSensitive size={16} /></button
  >
  <button
    aria-label="全词匹配"
    data-tip="全词匹配"
    aria-pressed={tab.wholeWord}
    onclick={() => {
      tab.wholeWord = !tab.wholeWord;
      scan(true);
    }}><WholeWord size={16} /></button
  >
  <button
    aria-label="正则表达式"
    data-tip="正则表达式"
    aria-pressed={tab.regex}
    onclick={() => {
      tab.regex = !tab.regex;
      scan(true);
    }}><Regex size={16} /></button
  >
  <small aria-live="polite" class:find-error={!!regexError}
    >{#if regexError}{regexError}{:else if tab.query && !hits.length}无结果{:else if index < 0 && hits.length}请先选择源码匹配项（共
      {hits.length}
      处）{:else}{index + 1} / {hits.length}{/if}</small
  >
  <button
    aria-label="上一处"
    data-tip="上一处 · Shift + Enter"
    disabled={!hits.length}
    onclick={() => navigate(-1)}><ArrowUp size={15} /></button
  >
  <button
    aria-label="下一处"
    data-tip="下一处 · Enter"
    disabled={!hits.length}
    onclick={() => navigate(1)}><ArrowDown size={15} /></button
  >
  {#if replace}
    <input placeholder="替换为" aria-label="替换为" bind:value={replacement} onkeydown={keydown} />
    <button disabled={index < 0} onclick={() => change()}>替换</button>
    <button disabled={index < 0} onclick={() => change(true)}>全部替换</button>
  {:else}
    <button aria-label="展开替换" data-tip="查找替换" data-command="replace" onclick={showReplace}
      ><Replace size={15} /></button
    >
  {/if}
  <button aria-label="关闭查找" onclick={close}><X size={15} /></button>
</div>

<style>
  .findbar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    padding: 7px 12px;
    gap: 5px;
    font-size: 13px;
    background: var(--paper);
    border-bottom: 1px solid var(--edge);
  }
  input {
    height: 29px;
    width: clamp(145px, 23vw, 280px);
    background: var(--soft);
    color: inherit;
    border: 1px solid var(--edge);
    padding: 0 9px;
    border-radius: 7px;
    outline: none;
  }
  input:focus-visible {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--tint);
  }
  small {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    min-width: 44px;
    text-align: center;
  }
  small.find-error {
    color: var(--danger);
    font-weight: 550;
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
