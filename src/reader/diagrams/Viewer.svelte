<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    Minus,
    Plus,
    Scan,
    Search,
    X,
    ChevronUp,
    ChevronDown,
    Map as MapIcon,
  } from "lucide-svelte";
  import Figure from "./Figure.svelte";
  import Tools from "./Tools.svelte";
  import { fit, clampScale, axis } from "./zoom";
  import type { Media } from "./drawing";
  import { mac, mod } from "../../bridge/native";
  import { listen } from "@tauri-apps/api/event";
  let {
    media,
    close,
    standalone = false,
  }: { media: Media; close: () => void; standalone?: boolean } = $props();
  let dialog: HTMLDialogElement, port: HTMLElement, stage: HTMLElement;
  let search = $state<HTMLInputElement>();
  let scale = $state(1),
    fitting = $state(true),
    map = $state(true),
    query = $state(""),
    match = $state(0);
  let showSearch = $state(false),
    width = $state(1),
    height = $state(1),
    left = $state(0),
    top = $state(0);
  let panning = $state(false);
  const chart = $derived(media.graph?.drawing);
  const natural = $derived(fit(width, height, media.width, media.height));
  const w = $derived(scale * media.width),
    h = $derived(scale * media.height);
  const horizontal = $derived(axis(left, width, w)),
    vertical = $derived(axis(top, height, h));
  const url = $derived(media.url ?? chart?.url);
  const large = $derived(w > width || h > height);
  const results = $derived(
    query.trim()
      ? (chart?.nodes.filter((n) =>
          (n.label + " " + n.key).toLowerCase().includes(query.toLowerCase().trim()),
        ) ?? [])
      : [],
  );
  const node = $derived(results[match]);
  function read() {
    left = port.scrollLeft;
    top = port.scrollTop;
  }
  function zoom(value: number, x = width / 2, y = height / 2, adapt = false) {
    if (!Number.isFinite(value)) return;
    const before = stage.getBoundingClientRect(),
      bounds = port.getBoundingClientRect();
    const u = (x + bounds.left - before.left) / before.width,
      v = (y + bounds.top - before.top) / before.height;
    fitting = adapt;
    scale = clampScale(value, natural);
    tick().then(() => {
      if (!stage?.isConnected) return;
      const after = stage.getBoundingClientRect();
      port.scrollLeft += after.left + u * after.width - x - bounds.left;
      port.scrollTop += after.top + v * after.height - y - bounds.top;
      read();
    });
  }
  function reset() {
    zoom(natural, width / 2, height / 2, true);
  }
  function locate(step: number) {
    if (!results.length) return;
    match = (match + results.length + step) % results.length;
    const target = results[match];
    const offsets = chart!.viewBox.split(/[ ,]+/).map(Number);
    if (scale < 1) zoom(1);
    tick().then(() => {
      if (!port?.isConnected) return;
      port.scrollLeft = 20 + (target.x + target.width / 2 - offsets[0]) * scale - width / 2;
      port.scrollTop = 20 + (target.y + target.height / 2 - offsets[1]) * scale - height / 2;
    });
  }
  function find() {
    if (!chart?.nodes.length) return;
    showSearch = true;
    tick().then(() => {
      search?.focus();
      search?.select();
    });
  }
  function command(cmd: string) {
    if (cmd === "larger") zoom(scale * 1.25);
    if (cmd === "smaller") zoom(scale / 1.25);
    if (cmd === "reset") zoom(1);
    if (cmd === "find") find();
  }
  function key(e: KeyboardEvent) {
    if (e.isComposing || e.defaultPrevented || dialog.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (showSearch) {
        showSearch = false;
        query = "";
        port.focus();
      } else close();
      return;
    }
    if (e.key === "Enter" && e.target === search) {
      e.preventDefault();
      locate(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.target === search && !e.metaKey && !e.ctrlKey) return;
    const cmd = (
      { "=": "larger", "+": "larger", "-": "smaller", "0": "reset", f: "find" } as Record<
        string,
        string
      >
    )[e.key.toLowerCase()];
    if (cmd) {
      e.preventDefault();
      command(cmd);
    }
  }
  function gestures(el: HTMLElement) {
    const ctrl = new AbortController(),
      opts = { signal: ctrl.signal, passive: false };
    let origin = 1,
      drag: { x: number; y: number } | undefined;
    function change(e: Event, next: number) {
      e.preventDefault();
      const r = el.getBoundingClientRect(),
        event = e as MouseEvent;
      zoom(
        next,
        Number.isFinite(event.clientX) ? event.clientX - r.left : width / 2,
        Number.isFinite(event.clientY) ? event.clientY - r.top : height / 2,
      );
    }
    el.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) change(e, scale * Math.exp(-e.deltaY * 0.012));
      },
      opts,
    );
    el.addEventListener(
      "gesturestart",
      (e) => {
        e.preventDefault();
        origin = scale;
      },
      opts,
    );
    el.addEventListener(
      "gesturechange",
      (e) => change(e, origin * (e as Event & { scale: number }).scale),
      opts,
    );
    el.addEventListener("gestureend", (e) => e.preventDefault(), opts);
    el.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0 || !large) return;
        el.setPointerCapture(e.pointerId);
        drag = { x: el.scrollLeft + e.clientX, y: el.scrollTop + e.clientY };
        panning = true;
      },
      opts,
    );
    el.addEventListener(
      "pointermove",
      (e) => {
        if (drag) {
          el.scrollLeft = drag.x - e.clientX;
          el.scrollTop = drag.y - e.clientY;
        }
      },
      opts,
    );
    el.addEventListener(
      "lostpointercapture",
      () => {
        drag = undefined;
        panning = false;
      },
      opts,
    );
    el.addEventListener("dblclick", () => (fitting ? zoom(1) : reset()), opts);
    return { destroy: () => ctrl.abort() };
  }
  function moveMap(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    if (e.type === "pointerdown") el.setPointerCapture(e.pointerId);
    if (!el.hasPointerCapture(e.pointerId)) return;
    const rect = el.getBoundingClientRect();
    port.scrollLeft = 20 + (w * (e.clientX - rect.left)) / rect.width - width / 2;
    port.scrollTop = 20 + (h * (e.clientY - rect.top)) / rect.height - height / 2;
  }
  function formula(el: HTMLElement) {
    if (media.formula) el.replaceChildren(media.formula.cloneNode(true));
  }
  onMount(() => {
    const previous = document.activeElement;
    dialog.showModal();
    port.focus({ preventScroll: true });
    const resize = () => {
      width = port.clientWidth;
      height = port.clientHeight;
      if (fitting) reset();
      else read();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(port);
    resize();
    const off = standalone ? listen<string>("diagram-key", (e) => command(e.payload)) : undefined;
    return () => {
      observer.disconnect();
      off?.then((remove) => remove());
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  });
</script>

<dialog
  class="media-viewer"
  class:standalone
  bind:this={dialog}
  aria-label="放大查看"
  onkeydown={key}
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onpointerdown={(e) => {
    if (e.target === dialog) close();
  }}
>
  <div class="controls">
    <strong>{media.title}</strong>
    {#if chart?.nodes.length}<button
        class="icon"
        aria-label="查找图中节点"
        data-keys={mod + "F"}
        aria-pressed={showSearch}
        onclick={() => {
          if (showSearch) {
            showSearch = false;
            query = "";
          } else find();
        }}><Search size={16} /></button
      >{/if}
    <div class="zoom">
      <button aria-label="缩小" data-keys={mod + "−"} onclick={() => command("smaller")}
        ><Minus size={15} /></button
      >
      <button
        class="percent"
        aria-label="原始大小"
        data-keys={mod + "0"}
        onclick={() => command("reset")}>{Math.round(scale * 1000) / 10}%</button
      >
      <button aria-label="放大" data-keys={mod + "="} onclick={() => command("larger")}
        ><Plus size={15} /></button
      >
    </div>
    <button class="icon" aria-pressed={fitting} aria-label="适合窗口" onclick={reset}
      ><Scan size={16} /></button
    >
    {#if url}<button
        class="icon"
        aria-label="缩略地图"
        aria-pressed={map}
        disabled={!large}
        onclick={() => (map = !map)}><MapIcon size={15} /></button
      >{/if}
    {#if media.graph}<Tools graph={media.graph} source={media.graph.source} {standalone} />{/if}
    <button class="icon" aria-label="关闭查看器" data-keys="Esc" onclick={close}
      ><X size={17} /></button
    >
  </div>
  {#if showSearch}
    <div class="lookup">
      <Search size={14} /><input
        aria-label="查找节点"
        placeholder="输入节点名称或 ID"
        bind:this={search}
        bind:value={query}
        oninput={() => {
          match = 0;
          tick().then(() => locate(0));
        }}
      />
      <span>{results.length ? match + 1 + " / " + results.length : query ? "无结果" : ""}</span>
      <button
        class="icon"
        aria-label="上一节点"
        disabled={!results.length}
        onclick={() => locate(-1)}><ChevronUp size={14} /></button
      >
      <button
        class="icon"
        aria-label="下一节点"
        disabled={!results.length}
        onclick={() => locate(1)}><ChevronDown size={14} /></button
      >
    </div>
  {/if}
  <div
    class="port"
    class:large
    class:panning
    tabindex="-1"
    role="region"
    aria-label="查看画布"
    bind:this={port}
    onscroll={read}
    use:gestures
  >
    <div class="stage-wrap">
      <div class="stage" bind:this={stage} style:width={w + "px"} style:height={h + "px"}>
        {#if chart}<Figure drawing={chart} selected={node?.key} alt={media.title} />
        {:else if media.formula}<div
            class="math"
            style:width={media.width + "px"}
            style:transform={"scale(" + scale + ")"}
            use:formula
          ></div>
        {:else}<img src={url} alt={media.title} draggable="false" />{/if}
      </div>
    </div>
  </div>
  {#if map && large && url}
    <button
      class="minimap"
      aria-label="拖动缩略地图定位"
      onpointerdown={moveMap}
      onpointermove={moveMap}
      style:width={Math.min(154, (112 * media.width) / media.height) + "px"}
      style:aspect-ratio={media.width + "/" + media.height}
    >
      <img src={url} alt="" draggable="false" />
      <span
        style:left={horizontal.start * 100 + "%"}
        style:top={vertical.start * 100 + "%"}
        style:width={horizontal.span * 100 + "%"}
        style:height={vertical.span * 100 + "%"}
      ></span>
    </button>
  {/if}
  <div class="helper">
    {mac ? "⌘" : "Ctrl"} + 滚轮缩放 · 拖动平移 · 双击切换适合窗口与原始大小 · Esc 返回
  </div>
</dialog>

<style>
  .media-viewer {
    position: fixed;
    inset: 0;
    margin: auto;
    width: 96vw;
    height: 94vh;
    max-width: none;
    max-height: none;
    overflow: hidden;
    padding: 0;
    background: var(--paper);
    color: var(--ink);
    border: 1px solid var(--edge);
    box-shadow: 0 18px 90px #0003;
    border-radius: 17px;
    font:
      14px/1.5 -apple-system,
      BlinkMacSystemFont,
      "Segoe UI",
      "PingFang SC",
      "Microsoft YaHei",
      sans-serif;
    text-align: left;
  }
  .media-viewer.standalone {
    width: 100vw;
    height: 100vh;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
  .media-viewer[open] {
    display: flex;
    flex-direction: column;
  }
  .media-viewer::backdrop {
    background: #0b10215e;
  }
  .controls,
  .zoom,
  .lookup {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .controls {
    padding: 9px 13px;
    border-bottom: 1px solid var(--edge);
    flex-wrap: wrap;
  }
  .controls strong {
    font-weight: 560;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    min-width: 42px;
    flex: 1;
    margin: 0 6px;
  }
  .zoom {
    padding: 2px;
    background: var(--soft);
    border-radius: 15px;
    gap: 1px;
  }
  .zoom button {
    height: 25px;
    min-width: 26px;
    border-radius: 13px;
  }
  .percent {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    padding: 0 5px;
  }
  .port {
    flex: 1;
    min-height: 0;
    overflow: auto;
    touch-action: none;
    overscroll-behavior: contain;
    outline: none;
    cursor: zoom-in;
    user-select: none;
    -webkit-user-select: none;
    overflow-anchor: none;
  }
  .large {
    cursor: grab;
  }
  .panning {
    cursor: grabbing;
  }
  .stage-wrap {
    display: grid;
    place-items: center;
    min-height: 100%;
    width: max-content;
    min-width: 100%;
    padding: 20px;
  }
  .stage {
    flex: none;
    line-height: normal;
  }
  .stage > img,
  .minimap > img {
    display: block;
    max-width: none;
    margin: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    border-radius: 0;
  }
  .math {
    transform-origin: top left;
  }
  .math :global(.katex-display) {
    margin: 0;
  }
  .helper {
    padding: 8px 5px;
    color: var(--muted);
    border-top: 1px solid var(--edge);
    text-align: center;
    font-size: 12px;
  }
  .lookup {
    border-bottom: 1px solid var(--edge);
    padding: 5px 16px;
    font-size: 12px;
    color: var(--muted);
  }
  .lookup input {
    flex: 1;
    font: inherit;
    font-size: 14px;
    background: none;
    color: var(--ink);
    border: none;
    outline: none;
    padding: 4px;
  }
  .minimap {
    position: absolute;
    right: 24px;
    bottom: 60px;
    display: block;
    border: 1px solid var(--edge);
    box-shadow: 0 3px 20px #0002;
    overflow: hidden;
    cursor: crosshair;
    touch-action: none;
    background: var(--paper);
    border-radius: 5px;
    padding: 0;
  }
  .minimap span {
    position: absolute;
    box-shadow: 0 0 0 240px #12182538;
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    pointer-events: none;
  }
  @media (max-width: 640px) {
    .controls {
      padding: 8px 4px;
      gap: 2px;
    }
    .controls strong {
      display: none;
    }
    .helper {
      font-size: 11px;
    }
  }
</style>
