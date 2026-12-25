<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import Reader from "../reader/Reader.svelte";
  import TextReader from "../reader/TextReader.svelte";
  import TableReader from "../reader/TableReader.svelte";
  import type { Options } from "../reader/diagrams/drawing";
  import { charts, headings, type compilePreview } from "../reader/render";
  import { synchronize, jump, sourceLine } from "../sync/scroll";
  import { documentStats, type DocumentStats } from "../documents/stats";
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import type { TocEntry } from "../documents/folder";
  import type { Tab } from "../documents/tab.svelte";

  export interface OutlineSnapshot {
    toc: TocEntry[];
    charts: TocEntry[];
    activeHeading: number;
    stats: DocumentStats;
  }

  let {
    tab,
    report,
    format,
    options,
    allowRemoteImages = false,
    showLineNumbers = true,
    outlineActive = false,
    onOutlineChange,
  }: {
    options: Options;
    tab: Tab;
    report: (error: unknown) => void;
    format: () => void;
    allowRemoteImages?: boolean;
    showLineNumbers?: boolean;
    outlineActive?: boolean;
    onOutlineChange?: (snapshot: OutlineSnapshot) => void;
  } = $props();
  let container: HTMLElement;
  let content = $state("");
  let issue = $state("");
  const preview = $derived(tab.split ? content : tab.text);
  const wantOutline = $derived(tab.outline || outlineActive);
  const stats = $derived(
    wantOutline && tab.format.kind === "markdown"
      ? documentStats(preview)
      : { words: 0, chars: 0, lines: 0, minutes: 0 },
  );
  type Preview = ReturnType<typeof compilePreview>;
  let prepared = $state.raw<Preview>();
  const tocList = $derived(
    wantOutline && tab.format.kind === "markdown" ? (prepared?.toc ?? headings(content)) : [],
  );
  const chartList = $derived(
    wantOutline && tab.format.kind === "markdown" ? (prepared?.charts ?? charts(content)) : [],
  );
  const activeList = $derived(tab.chartIndex ? chartList : tocList);
  let activeHeading = $state(0);
  let manualPauseUntil = 0;

  export function jumpToLine(line: number) {
    jump(tab.view, container?.querySelector(".reader") ?? null, line);
  }
  export function pauseOutlineFollow() {
    manualPauseUntil = performance.now() + 2000;
  }

  $effect(() => {
    onOutlineChange?.({
      toc: tocList,
      charts: chartList,
      activeHeading,
      stats,
    });
  });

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
    if (tab.split || wantOutline) {
      content = untrack(() => tab.text);
      prepared = undefined;
    } else stopWorker();
  });
  $effect(() => {
    const text = tab.text,
      kind = tab.format.kind;
    const { editing, split } = tab;
    const outline = wantOutline;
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
          worker.postMessage({
            version,
            text,
            outline,
            split,
            allowRemote: allowRemoteImages || tab.allowRemoteImages,
          });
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
  $effect(() => {
    if (!wantOutline || !activeList.length) return;
    const view = tab.view;
    const rows = activeList;
    const chartIndex = tab.chartIndex;
    const reader = container.querySelector<HTMLElement>(".reader");
    const scroll = reader ?? view?.scrollDOM;
    if (!scroll) return;
    let frame = 0;
    let headingNodes: HTMLElement[] = [];
    let dirty = true;
    function refresh() {
      frame = 0;
      if (!scroll?.isConnected) return;
      let next = 0;
      if (reader) {
        if (dirty) {
          headingNodes = Array.from(
            reader.querySelectorAll<HTMLElement>(
              chartIndex ? "[data-chart-line]" : ":is(h1,h2,h3,h4,h5,h6)[data-source-line]",
            ),
          );
          dirty = false;
        }
        const top = reader.getBoundingClientRect().top + 105;
        let lo = 0,
          hi = headingNodes.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (headingNodes[mid].getBoundingClientRect().top <= top) lo = mid + 1;
          else hi = mid;
        }
        next = Number(headingNodes[Math.max(0, lo - 1)]?.dataset.sourceLine);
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
      if (performance.now() > manualPauseUntil)
        tick().then(() =>
          document.querySelector(".sidebar [aria-current]")?.scrollIntoView({ block: "nearest" }),
        );
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(refresh);
    };
    const observer = new MutationObserver(() => {
      dirty = true;
      schedule();
    });
    if (reader) observer.observe(reader, { childList: true, subtree: true });
    scroll.addEventListener("scroll", schedule);
    schedule();
    return () => {
      observer.disconnect();
      scroll.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
    };
  });
  function openLiveLink(href: string) {
    if (/^https?:\/\/|^mailto:/i.test(href)) {
      openUrl(href).catch(report);
      return;
    }
    try {
      const [path, ...parts] = href.split("#");
      const anchor = decodeURIComponent(parts.join("#"));
      if (path) {
        invoke("open_link", { key: tab.id, relative: decodeURIComponent(path), anchor }).catch(
          report,
        );
      }
    } catch {
      report("无法识别链接地址。");
    }
  }
  function editor(node: HTMLElement) {
    let instance: ReturnType<typeof import("../editor/editor").mountEditor> | undefined;
    let destroyed = false;
    $effect(() => {
      const lang = tab.format.language;
      instance?.setLanguage(lang).catch(report);
    });
    $effect(() => {
      const liveEnabled = tab.format.kind === "markdown" && tab.editing && tab.live && !tab.split;
      const ctx = liveEnabled
        ? {
            tabId: tab.id,
            allowOutside: tab.allowOutsideImages,
            allowRemote: allowRemoteImages || tab.allowRemoteImages,
            theme: options.theme,
            chartStyle: options.style,
            onOpenLink: openLiveLink,
          }
        : undefined;
      instance?.setLivePreview(liveEnabled, ctx).catch(report);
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
        const liveEnabled = tab.format.kind === "markdown" && tab.editing && tab.live && !tab.split;
        return Promise.all([
          instance.setLanguage(tab.format.language),
          instance.setLivePreview(
            liveEnabled,
            liveEnabled
              ? {
                  tabId: tab.id,
                  allowOutside: tab.allowOutsideImages,
                  allowRemote: allowRemoteImages || tab.allowRemoteImages,
                  theme: options.theme,
                  chartStyle: options.style,
                  onOpenLink: openLiveLink,
                }
              : undefined,
          ),
        ]);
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
      (tab.splitRatio = Math.max(
        24,
        Math.min(76, (100 * (event.clientX - bounds.x)) / bounds.width),
      ));
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  }
</script>

<div
  class="document"
  class:split={tab.split}
  bind:this={container}
  style:--ratio={tab.splitRatio + "%"}
>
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
        ondblclick={() => (tab.splitRatio = 50)}
        onkeydown={(e) => {
          if (e.key === "ArrowLeft") tab.splitRatio = Math.max(24, tab.splitRatio - 4);
          if (e.key === "ArrowRight") tab.splitRatio = Math.min(76, tab.splitRatio + 4);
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
          allowRemoteGlobal={allowRemoteImages}
          {report}
        />
      {:else if tab.format.kind === "csv"}
        <TableReader {tab} text={preview} />
      {:else if tab.format.kind === "json"}
        {#await import("../reader/JsonReader.svelte")}
          <TextReader {tab} {showLineNumbers} />
        {:then reader}
          <reader.default {tab} {format} />
        {:catch}
          <TextReader {tab} {showLineNumbers} />
        {/await}
      {:else}
        <TextReader {tab} {showLineNumbers} />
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
  .json-status {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-weight: 560;
    font-size: 12px;
    padding: 8px 20px;
    color: var(--muted);
    border-bottom: 1px solid var(--edge);
  }
  .json-status button {
    padding: 5px;
    color: var(--accent);
  }
</style>
