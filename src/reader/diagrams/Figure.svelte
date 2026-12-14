<script lang="ts">
  import type { Drawing } from "./drawing";
  let {
    drawing,
    selected = "",
    alt,
  }: { drawing: Drawing; selected?: string; alt: string } = $props();
  let hover = $state("");
  const current = $derived(hover || selected);
  const links = $derived(
    current ? drawing.edges.filter((e) => e.from === current || e.to === current) : [],
  );
  const related = $derived(new Set(links.flatMap((e) => [e.from, e.to])));
</script>

<div class="chart-figure" style:background={drawing.paper}>
  <img src={drawing.url} {alt} draggable="false" />
  {#if drawing.nodes.length}
    <svg class="targets" aria-hidden="true" viewBox={drawing.viewBox}>
      {#each links as edge, i (i)}<path
          d={edge.path}
          fill="none"
          stroke="var(--accent)"
          stroke-width="2.5"
          opacity=".85"
          pointer-events="none"
        />{/each}
      {#each drawing.nodes as node, i (i)}
        {@const active = current === node.key}
        {@const connected = related.has(node.key)}
        <rect
          role="presentation"
          x={node.x}
          y={node.y}
          width={node.width}
          height={node.height}
          rx="7"
          fill={active
            ? "var(--accent)"
            : current && links.length && !connected
              ? drawing.paper
              : "transparent"}
          fill-opacity={active ? 0.08 : 0.55}
          stroke={active || connected ? "var(--accent)" : "none"}
          stroke-width={active ? 2.5 : 1.5}
          onpointerenter={(e) => {
            if (!e.buttons && e.pointerType !== "touch") hover = node.key;
          }}
          onpointerleave={() => (hover = "")}
        />
      {/each}
    </svg>
  {/if}
</div>

<style>
  .chart-figure {
    display: block;
    position: relative;
    width: 100%;
    border-radius: 8px;
    overflow: hidden;
    line-height: 0;
  }
  .chart-figure img {
    display: block;
    width: 100%;
    max-width: none;
    height: auto;
    margin: 0;
    border-radius: 0;
    pointer-events: none;
  }
  .targets {
    position: absolute;
    width: 100%;
    height: 100%;
    inset: 0;
    overflow: visible;
  }
</style>
