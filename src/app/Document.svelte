<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { X } from "lucide-svelte";
  import Reader from "../reader/Reader.svelte";
  import TextReader from "../reader/TextReader.svelte";
  import TableReader from "../reader/TableReader.svelte";
  import { headings, type compilePreview } from "../reader/render";
  import { synchronize, jump } from "../sync/scroll";
  import type { Tab } from "../documents/tab.svelte";

  let { tab, report, format }: { tab: Tab; report: (error: unknown) => void; format: () => void } =
    $props();
  let container: HTMLElement;
  let content = $state("");
  let issue = $state("");
  let ratio = $state(50);
  const preview = $derived(tab.split ? content : tab.text);
  type Preview = ReturnType<typeof compilePreview>;
  let prepared = $state.raw<Preview>();
  const toc = $derived(tab.outline ? (prepared?.toc ?? headings(content)) : []);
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
  <aside>
    <div>
      文档大纲<button class="icon" aria-label="关闭大纲" onclick={() => (tab.outline = false)}
        ><X size={15} /></button
      >
    </div>
    {#each toc as entry (entry.line)}
      <button
        title={entry.title}
        style:padding-left={10 + (entry.level - 1) * 11 + "px"}
        onclick={() => jump(tab.view, container.querySelector(".reader"), entry.line)}
        >{entry.title}</button
      >
    {:else}<p>文档还没有标题</p>{/each}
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
        <Reader {tab} text={preview} prepared={tab.split ? prepared?.html : undefined} {report} />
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
