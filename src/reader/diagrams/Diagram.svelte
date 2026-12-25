<script lang="ts">
  import { untrack } from "svelte";
  import { Expand, PencilLine, ChevronRight, ChevronDown, TriangleAlert } from "lucide-svelte";
  import { draw, failure, type Drawing, type Options, type Graph } from "./drawing";
  import Figure from "./Figure.svelte";
  import Tools from "./Tools.svelte";
  import Viewer from "./Viewer.svelte";
  import type { Tab } from "../../documents/tab.svelte";

  let {
    nearby,
    source,
    line,
    title,
    tab,
    options,
    edit,
    cache,
  }: {
    nearby: boolean;
    source: string;
    line: number;
    title: string;
    tab: Tab;
    options: Options;
    edit: (line: number) => void;
    cache: Map<string, Drawing>;
  } = $props();
  const initial = untrack(() => tab.chartStates.get(line));
  let collapsed = $state(initial === "folded"),
    code = $state(initial === "code");
  let graph = $state.raw<Graph>();
  let error = $state<{ line: number; reason: string }>();
  let viewing = $state(false);
  function remember() {
    if (collapsed || code) tab.chartStates.set(line, collapsed ? "folded" : "code");
    else tab.chartStates.delete(line);
  }
  $effect(() => {
    if (collapsed || (!nearby && !viewing)) return;
    const config = options;
    const previous = untrack(() => graph);
    if (
      previous &&
      previous.source === source &&
      previous.options.theme.id === config.theme.id &&
      previous.options.style === config.style
    )
      return;
    const key = JSON.stringify([config.theme.id, config.style, source]);
    const cached = cache.get(key);

    let live = true;
    function install(drawing: Drawing) {
      if (!live) return;
      graph = { drawing, source, title, key: tab.id, options: config };
      if (!cached && drawing.svg.length < 500000) {
        if (cache.size >= 12) cache.delete(cache.keys().next().value!);
        cache.set(key, drawing);
      }
    }
    error = undefined;
    if (cached) install(cached);
    else {
      const timer = setTimeout(
        () =>
          draw(source, config, () => live)
            .then(install)
            .catch((e) => {
              if (live) {
                graph = undefined;
                error = failure(e, line);
              }
            }),
        previous ? 85 : 0,
      );
      return () => {
        live = false;
        clearTimeout(timer);
      };
    }
  });
</script>

<div class="chart-block" class:collapsed class:withSource={code || !!error}>
  <div class="chart-toolbar">
    <button
      class="icon"
      aria-label={collapsed ? "展开图表" : "折叠图表"}
      aria-expanded={!collapsed}
      onclick={() => {
        collapsed = !collapsed;
        remember();
      }}
      >{#if collapsed}<ChevronRight size={15} />{:else}<ChevronDown size={15} />{/if}</button
    >
    {#if collapsed}<button
        class="name"
        onclick={() => {
          collapsed = false;
          remember();
        }}>{title}</button
      >
    {:else}
      <div class="switcher">
        <button
          aria-pressed={!code && !error}
          disabled={!!error}
          onclick={() => {
            code = false;
            remember();
          }}>图表</button
        >
        <button
          aria-pressed={code || !!error}
          onclick={() => {
            code = true;
            remember();
          }}>源码</button
        >
      </div>
    {/if}
    <span class="space-fill"></span>
    <button
      class="icon"
      aria-label="编辑此图"
      data-hint={"跳到第 " + (error?.line ?? line + 1) + " 行"}
      onclick={() => edit(error?.line ?? line + 1)}><PencilLine size={14} /></button
    >
    {#if graph}<button
        class="icon"
        aria-label="放大查看"
        data-hint="缩放、拖动、搜索图中节点"
        onclick={() => (viewing = true)}><Expand size={15} /></button
      >{/if}
    <Tools {source} {graph} code={code || !!error} />
  </div>
  {#if !collapsed}
    {#if error}<div class="issue" role="alert">
        <TriangleAlert size={15} /><span>图表未渲染 · 第 {error.line} 行 {error.reason}</span
        ><button onclick={() => edit(error!.line)}>定位源码</button>
      </div>{/if}
    {#if code || error}<pre><code>{source}</code></pre>
    {:else if graph}
      <button
        class="chart-open"
        aria-label={"放大查看 · " + title}
        style:max-width={Math.max(380, graph.drawing.width * 1.2) + "px"}
        onclick={() => (viewing = true)}
      >
        <Figure drawing={graph.drawing} alt={title} />
      </button>
    {:else}<p class="loading" role="status">正在绘制图表…</p>{/if}
  {/if}
</div>
{#if viewing && graph}<Viewer
    media={{ title, width: graph.drawing.width, height: graph.drawing.height, graph }}
    close={() => (viewing = false)}
  />{/if}

<style>
  .chart-block {
    position: relative;
    margin: 1.25em 0 1.5em;
    container-type: inline-size;
  }
  .chart-toolbar,
  .switcher,
  .issue {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .chart-toolbar {
    font-size: 12px;
    padding: 4px 0 7px;
    line-height: 1.5;
    border-bottom: 1px solid transparent;
    opacity: 0;
    transition: opacity 0.12s ease;
    flex-wrap: wrap;
  }
  .chart-block:hover .chart-toolbar,
  .chart-block:focus-within .chart-toolbar,
  .collapsed .chart-toolbar,
  .withSource .chart-toolbar,
  .chart-block:has(:global(dialog[open])) .chart-toolbar {
    opacity: 1;
    border-color: var(--edge);
  }
  .space-fill {
    flex: 1;
  }
  .switcher {
    background: var(--soft);
    padding: 2px;
    border-radius: 9px;
  }
  .switcher button,
  .issue button,
  .name {
    padding: 4px 9px;
    white-space: nowrap;
    border-radius: 7px;
    font-size: 12px;
    color: var(--muted);
  }
  .switcher button[aria-pressed="true"] {
    color: var(--accent);
    background: var(--paper);
    box-shadow: 0 1px 4px #19202b18;
  }
  .name {
    max-width: 55%;
    display: block;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
    text-align: left;
  }
  .issue {
    font-size: 13px;
    gap: 8px;
    padding: 8px;
    color: var(--danger);
    overflow-wrap: anywhere;
  }
  .issue span {
    flex: 1;
  }
  .chart-open {
    cursor: zoom-in;
    display: block;
    width: 100%;
    padding: 0;
    margin: 12px auto 0;
    border-radius: 8px;
  }
  .chart-open:hover {
    background: none;
  }
  .chart-block pre {
    margin: 6px 0;
  }
  .loading {
    font-size: 13px;
    color: var(--muted);
    text-align: center;
    padding: 22px;
  }
  @media (hover: none) {
    .chart-toolbar {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .chart-toolbar {
      transition: none;
    }
  }
  @container (max-width:345px) {
    .switcher button {
      padding: 4px;
    }
    .chart-toolbar {
      gap: 1px;
    }
  }
</style>
