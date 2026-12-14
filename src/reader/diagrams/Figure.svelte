<script lang="ts">
  import type { Drawing } from "./drawing";
  let {
    drawing,
    selected = "",
    alt,
  }: { drawing: Drawing; selected?: string; alt: string } = $props();
  let hover = $state("");
  const maskId = $props.id();
  const bounds = $derived.by(() => {
    const [x, y, width, height] = drawing.viewBox.split(/[ ,]+/).map(Number);
    return { x, y, width, height };
  });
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
      {#if links.length && drawing.labels.length}
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" {...bounds}>
            <rect {...bounds} fill="white" />
            {#each drawing.labels as label, i (i)}
              <rect {...label} fill="black" />
            {/each}
          </mask>
        </defs>
      {/if}
      <g mask={drawing.labels.length && links.length ? "url(#" + maskId + ")" : undefined}>
        {#each links as edge, i (i)}<path
            d={edge.path}
            fill="none"
            stroke="var(--accent)"
            stroke-width="1.8"
            opacity=".85"
            pointer-events="none"
          />{/each}
      </g>
      {#each drawing.nodes as node, i (i)}
        {@const w = node.diamond ? node.width * Math.SQRT1_2 : node.width}
        {@const h = node.diamond ? w : node.height}
        {@const active = current === node.key}
        {@const connected = related.has(node.key)}
        <rect
          role="presentation"
          x={node.x + (node.width - w) / 2}
          y={node.y + (node.height - h) / 2}
          width={w}
          height={h}
          transform={node.diamond
            ? "rotate(45 " + (node.x + node.width / 2) + " " + (node.y + node.height / 2) + ")"
            : undefined}
          rx={node.diamond ? Math.min(11, w / 6) : 11}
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

  @media (prefers-reduced-motion: no-preference) {
    .targets > rect {
      transition:
        fill-opacity 0.16s ease,
        stroke 0.14s ease;
    }
    .targets path {
      animation: trace 0.48s ease-out;
    }
    @keyframes trace {
      from {
        opacity: 0.3;
        stroke-dasharray: 3 8;
        stroke-dashoffset: 22;
      }
      to {
        opacity: 0.85;
        stroke-dasharray: 11 0;
        stroke-dashoffset: 0;
      }
    }
  }
</style>
