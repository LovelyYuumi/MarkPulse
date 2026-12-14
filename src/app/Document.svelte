<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { X } from "lucide-svelte";
  import Reader from "../reader/Reader.svelte";
  import TextReader from "../reader/TextReader.svelte";
  import TableReader from "../reader/TableReader.svelte";
  import type { Options } from "../reader/diagrams/drawing";
  import { charts, headings, type compilePreview } from "../reader/render";
  import { synchronize, jump, sourceLine } from "../sync/scroll";
  import type { Tab } from "../documents/tab.svelte";

  let {
    tab,
    report,
    format,
    options,
  }: { options: Options; tab: Tab; report: (error: unknown) => void; format: () => void } =
    $props();
  let container: HTMLElement;
  let content = $state("");
  let issue = $state("");
  let ratio = $state(50);
  const preview = $derived(tab.split ? content : tab.text);
  type Preview = ReturnType<typeof compilePreview>;
  let prepared = $state.raw<Preview>();
  const toc = $derived(
    !tab.outline
      ? []
      : tab.chartIndex
        ? (prepared?.charts ?? charts(content))
        : (prepared?.toc ?? headings(content)),
  );
  function editChart(line: number) {
    if (tab.view) {
      const doc = tab.view.state.doc;
      const anchor = doc.line(Math.min(line, doc.lines)).from;
      tab.view.dispatch({ selection: { anchor }, scrollIntoView: true });
      tab.view.focus();
    } else {
      tab.seek = undefined;
      tab.pendingCursor = { from: -1, to: -1, line };
      tab.pendingLine = line;
      tab.editing = true;
    }
  }
  let latest = 0;
  let worker: Worker | undefined;
  function stopWorker() {
    worker?.terminate();
    worker = undefined;
  }
  onDestroy(stopWorker);
  // Enter split view using the current buffer even after a long source-only session.
  $effect.pre(() => {
    if (tab.split || tab.outline) {
      content = untrack(() => tab.text);
      prepared = undefined;
    } else stopWorker();
  });
  $effect(() => {
    const text = tab.text,
      kind = tab.format.kind;
    const { editing, split, outline } = tab;
    const version = ++latest;
    const comments = tab.format.language === "jsonc";
    if (kind !== "json") issue = "";
    if (!split && !outline && kind !== "json") return;
    function commit(result?: Preview) {
      if (version !== latest) return;
      prepared = result;
      content = text;
    }
    const delay = setTimeout(() => {
      if (kind === "json" && editing) {
        import("../reader/json").then(({ inspectJson }) => {
          if (version === latest) issue = inspectJson(text, comments).error;
        });
      }
      if (untrack(() => content) === text) return;
      if (kind === "markdown" && text.length >= 65536 && typeof Worker !== "undefined") {
        try {
          worker ??= new Worker(new URL("../reader/preview.worker.ts", import.meta.url), {
            type: "module",
          });
          worker.onmessage = ({ data }) => {
            if (data.version === version) commit(data);
          };
          worker.onerror = () => {
            stopWorker();
            commit();
          };
          worker.postMessage({ version, text, outline, split });
          return;
        } catch {
          stopWorker();
        }
      }
      commit();
    }, 85);
    return () => clearTimeout(delay);
  });
  $effect(() => {
    const view = tab.view,
      split = tab.split,
      editing = tab.editing;
    const reader = container.querySelector<HTMLElement>(".reader");
    if (tab.pendingLine != null && (view || (!split && !editing && reader))) {
      const line = tab.pendingLine;
      tab.pendingLine = undefined;
      tick().then(() => jump(view, reader, line));
    }
    if (view && reader && split) return synchronize(view, reader);
  });
  let activeHeading = $state(0);
  let outlineNode = $state<HTMLElement>();
  $effect(() => {
    if (!tab.outline || !toc.length) return;
    const view = tab.view;
    const rows = toc;
    const chartIndex = tab.chartIndex;
    const reader = container.querySelector<HTMLElement>(".reader");
    const scroll = reader ?? view?.scrollDOM;
    if (!scroll) return;
    let frame = 0;
    let manual = 0;
    let headings: HTMLElement[] = [];
    let dirty = true;
    function refresh() {
      frame = 0;
      if (!scroll?.isConnected) return;
      let next = 0;
      if (reader) {
        if (dirty) {
          headings = Array.from(
            reader.querySelectorAll<HTMLElement>(
              chartIndex ? "[data-chart-line]" : ":is(h1,h2,h3,h4,h5,h6)[data-source-line]",
            ),
          );
          dirty = false;
        }
        const top = reader.getBoundingClientRect().top + 105;
        let lo = 0,
          hi = headings.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (headings[mid].getBoundingClientRect().top <= top) lo = mid + 1;
          else hi = mid;
        }
        next = Number(headings[Math.max(0, lo - 1)]?.dataset.sourceLine);
      } else if (view) {
        const line = sourceLine(view);
        for (const row of rows) {
          if (row.line > line) break;
          next = row.line;
        }
      }
      if (
        scroll.scrollHeight > scroll.clientHeight &&
        scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 2
      )
        next = rows[rows.length - 1].line;
      if (!next || next === activeHeading) return;
      activeHeading = next;
      if (performance.now() > manual)
        tick().then(() =>
          outlineNode?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" }),
        );
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(refresh);
    };
    const pause = () => (manual = performance.now() + 2000);
    const observer = new MutationObserver(() => {
      dirty = true;
      schedule();
    });
    if (reader) observer.observe(reader, { childList: true, subtree: true });
    const aside = outlineNode;
    aside?.addEventListener("wheel", pause);
    aside?.addEventListener("pointerdown", pause);
    scroll.addEventListener("scroll", schedule);
    schedule();
    return () => {
      observer.disconnect();
      scroll.removeEventListener("scroll", schedule);
      aside?.removeEventListener("wheel", pause);
      aside?.removeEventListener("pointerdown", pause);
      cancelAnimationFrame(frame);
    };
  });
  function editor(node: HTMLElement) {
    let instance: ReturnType<typeof import("../editor/editor").mountEditor> | undefined;
    let destroyed = false;
    $effect(() => {
      const lang = tab.format.language;
      instance?.setLanguage(lang).catch(report);
    });
    import("../editor/editor")
      .then(({ mountEditor }) => {
        if (destroyed) return;
        instance = mountEditor(node, tab);
        const target = tab.pendingCursor;
        const view = tab.view;
        if (target && view) {
          tab.pendingCursor = undefined;
          const line = Math.max(1, Math.min(view.state.doc.lines, Math.floor(target.line)));
          const at =
            target.to < 0
              ? view.state.doc.line(line).from
              : Math.min(view.state.doc.length, target.to);
          view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
          if (target.to > target.from) instance.flash(target.from, at);
        }
        return instance.setLanguage(tab.format.language);
      })
      .catch(report);
    return {
      destroy() {
        destroyed = true;
        instance?.destroy();
      },
    };
  }
  function resize(e: PointerEvent) {
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const bounds = container.getBoundingClientRect();
    handle.onpointermove = (event) =>
      (ratio = Math.max(24, Math.min(76, (100 * (event.clientX - bounds.x)) / bounds.width)));
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  }
</script>

{#if tab.outline && tab.format.kind === "markdown"}
  <aside bind:this={outlineNode}>
    <div>
      <button
        class="section"
        aria-pressed={!tab.chartIndex}
        onclick={() => (tab.chartIndex = false)}>大纲</button
      >
      <button class="section" aria-pressed={tab.chartIndex} onclick={() => (tab.chartIndex = true)}
        >图表</button
      >
      <button class="icon" aria-label="关闭大纲" onclick={() => (tab.outline = false)}
        ><X size={15} /></button
      >
    </div>
    {#each toc as entry (entry.line)}
      <button
        aria-current={entry.line === activeHeading ? "location" : undefined}
        data-tip={entry.title}
        style:padding-left={10 + (entry.level - 1) * 11 + "px"}
        onclick={() => jump(tab.view, container.querySelector(".reader"), entry.line)}
        >{entry.title}</button
      >
    {:else}<p>{tab.chartIndex ? "文档没有 Mermaid 图表" : "文档还没有标题"}</p>{/each}
  </aside>
{/if}
<div class="document" class:split={tab.split} bind:this={container} style:--ratio={ratio + "%"}>
  {#key tab.revision}
    {#if tab.editing || tab.split}
      <div class="editing">
        {#if tab.format.kind === "json"}<div class="json-status">
            <span>{issue || tab.format.language.toUpperCase()}</span><button onclick={format}
              >格式化</button
            >
          </div>{/if}
        <div class="source" use:editor></div>
      </div>
    {/if}
    {#if tab.split}
      <button
        class="grip"
        aria-label="拖动调整分栏，双击等分"
        onpointerdown={resize}
        ondblclick={() => (ratio = 50)}
        onkeydown={(e) => {
          if (e.key === "ArrowLeft") ratio = Math.max(24, ratio - 4);
          if (e.key === "ArrowRight") ratio = Math.min(76, ratio + 4);
        }}
      ></button>
    {/if}
    {#if !tab.editing || tab.split}
      {#if tab.format.kind === "markdown"}
        <Reader
          {tab}
          {options}
          edit={editChart}
          text={preview}
          prepared={tab.split ? prepared?.html : undefined}
          {report}
        />
      {:else if tab.format.kind === "csv"}
        <TableReader {tab} text={preview} />
      {:else if tab.format.kind === "json"}
        {#await import("../reader/JsonReader.svelte")}
          <TextReader {tab} />
        {:then reader}
          <reader.default {tab} {format} />
        {:catch}
          <TextReader {tab} />
        {/await}
      {:else}
        <TextReader {tab} />
      {/if}
    {/if}
  {/key}
</div>

<style>
  .document {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .split {
    grid-template-columns: minmax(0, var(--ratio)) 7px minmax(0, 1fr);
  }
  .editing {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
  }
  .source {
    min-height: 0;
    flex: 1;
  }
  .grip {
    background: linear-gradient(90deg, transparent 3px, var(--edge) 3px 4px, transparent 4px);
    cursor: col-resize;
    touch-action: none;
  }
  .grip:hover,
  .grip:focus-visible {
    background: var(--tint);
  }
  .grip:after {
    content: "";
    width: 3px;
    height: 34px;
    border-radius: 3px;
    background: var(--muted);
    opacity: 0.6;
  }
  aside {
    width: clamp(165px, 20vw, 260px);
    padding: 12px 9px;
    color: var(--muted);
    font-size: 13px;
    background: var(--soft);
    border-right: 1px solid var(--edge);
    overflow: auto;
  }
  aside div,
  .json-status {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-weight: 560;
    color: var(--ink);
    padding: 0 6px 9px 10px;
  }
  .section {
    font-size: 13px;
    color: var(--muted);
    padding: 4px 6px;
    border-radius: 6px;
  }
  .section[aria-pressed="true"] {
    color: var(--accent);
    background: var(--tint);
  }
  aside > button {
    display: block;
    text-align: left;
    padding: 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    width: 100%;
    border-radius: 6px;
  }
  aside > button[aria-current] {
    background: var(--tint);
    box-shadow: inset 3px 0 var(--accent);
    color: var(--accent);
    font-weight: 600;
  }
  aside > button:hover {
    color: var(--accent);
    background: var(--tint);
  }
  aside p {
    padding: 8px;
  }
  .json-status {
    font-size: 12px;
    padding: 8px 20px;
    color: var(--muted);
    border-bottom: 1px solid var(--edge);
  }
  .json-status button {
    padding: 5px;
    color: var(--accent);
  }
  @media (max-width: 720px) {
    aside {
      position: absolute;
      z-index: 4;
      top: 0;
      bottom: 0;
      box-shadow: 5px 0 14px #0001;
    }
  }
</style>
