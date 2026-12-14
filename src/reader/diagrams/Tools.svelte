<script lang="ts">
  import { Copy, Ellipsis, Download, CodeXml, ExternalLink, ImageDown, X } from "lucide-svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { onDestroy } from "svelte";
  import type { Graph, Background } from "./drawing";
  import { output } from "./output";
  let {
    graph,
    source,
    code = false,
    standalone = false,
  }: { graph?: Graph; source: string; code?: boolean; standalone?: boolean } = $props();
  let factor = $state(2),
    background = $state<Background>("theme"),
    busy = $state(false),
    feedback = $state("");
  let menu = $state<HTMLDialogElement>();
  let timer: ReturnType<typeof setTimeout>;
  onDestroy(() => clearTimeout(timer));
  function tell(value: string) {
    feedback = value;
    clearTimeout(timer);
    timer = setTimeout(() => (feedback = ""), 3500);
  }
  async function action(kind: "copy" | "source" | "svgCode" | "png" | "svg" | "detach") {
    if (busy) return;
    busy = true;
    feedback = "";
    try {
      if (kind === "source") {
        await navigator.clipboard.writeText(source);
        tell("已复制源码");
      } else if (graph) {
        if (kind === "detach") {
          const { title, options } = graph;
          await invoke("open_diagram", {
            snapshot: {
              source,
              title: title.slice(0, 160),
              theme: options.theme.id,
              style: options.style,
            },
          });
        } else tell(await output(graph, kind, factor, background));
      }
      if (menu?.open) menu.close();
    } catch (e) {
      tell(String(e).slice(0, 110));
    } finally {
      busy = false;
    }
  }
</script>

<span class="chart-tools">
  <button
    class="copy"
    disabled={busy}
    data-tip={code || !graph ? "复制 Mermaid 源码" : "复制 PNG 图片"}
    data-hint={code || !graph ? "不含代码围栏" : factor + "× · 更多菜单可选倍率和背景"}
    onclick={() => action(code || !graph ? "source" : "copy")}
    ><Copy size={14} />{code || !graph ? "复制源码" : "复制图片"}</button
  >
  {#if graph}<button
      class="icon"
      aria-label="更多图表操作"
      data-hint="另存为、复制 SVG、背景和倍率"
      onclick={() => menu?.showModal()}><Ellipsis size={17} /></button
    >{/if}
  {#if feedback && !menu?.open}<span class="reply" role="status">{feedback}</span>{/if}
</span>
<dialog
  class="output-dialog"
  bind:this={menu}
  aria-label="图表输出"
  onpointerdown={(e) => {
    if (e.target === menu) menu?.close();
  }}
>
  <div class="settings">
    <div class="line">
      <strong>图表输出</strong><button
        class="icon"
        aria-label="关闭输出设置"
        onclick={() => menu?.close()}><X size={15} /></button
      >
    </div>
    <div class="line">
      PNG 倍率<span
        >{#each [1, 2, 3] as n (n)}<button aria-pressed={factor === n} onclick={() => (factor = n)}
            >{n}×</button
          >{/each}</span
      >
    </div>
    <div class="line">
      背景<span
        >{#each ["theme", "white", "transparent"] as bg, i (bg)}<button
            aria-pressed={background === bg}
            onclick={() => (background = bg as Background)}>{["主题", "白色", "透明"][i]}</button
          >{/each}</span
      >
    </div>
    <div class="commands">
      <button disabled={busy} onclick={() => action("copy")}
        ><Copy size={15} />复制图片 · {factor}×</button
      >
      <button disabled={busy} onclick={() => action("source")}
        ><CodeXml size={15} />复制 Mermaid 源码</button
      >
      <button disabled={busy} onclick={() => action("svgCode")}
        ><CodeXml size={15} />复制 SVG 代码</button
      >
      <button disabled={busy} onclick={() => action("png")}
        ><ImageDown size={15} />保存 PNG 图片…</button
      >
      <button disabled={busy} onclick={() => action("svg")}
        ><Download size={15} />保存 SVG 矢量图…</button
      >
      {#if !standalone}<button
          disabled={busy}
          data-tip="在独立窗口查看"
          data-hint="保留当前快照，可对照编辑后的图表"
          onclick={() => action("detach")}><ExternalLink size={15} />在独立窗口查看</button
        >{/if}
    </div>
    {#if feedback}<div class="message" role="status">{feedback}</div>{/if}
  </div>
</dialog>

<style>
  .chart-tools {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  button {
    gap: 6px;
    padding: 6px 8px;
    font-weight: 500;
    font-size: 12px;
    border-radius: 7px;
  }
  .copy {
    color: var(--accent);
    white-space: nowrap;
  }
  .reply,
  .message {
    font-size: 12px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .reply {
    position: absolute;
    right: 0;
    top: 100%;
    width: max-content;
    max-width: 230px;
    padding: 5px 9px;
    background: var(--ink);
    color: var(--paper);
    border-radius: 7px;
    z-index: 5;
    pointer-events: none;
  }
  .output-dialog {
    width: min(338px, 90vw);
    max-height: 90vh;
    background: var(--paper);
    color: var(--ink);
    border: 1px solid var(--edge);
    border-radius: 15px;
    padding: 0;
    box-shadow: 0 16px 68px #05173338;
    outline: none;
    text-align: left;
    font-size: 13px;
  }
  .output-dialog::backdrop {
    background: #09122630;
  }
  .settings {
    padding: 14px 18px;
  }
  .line,
  .line span {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .line {
    margin-bottom: 10px;
  }
  .line span {
    padding: 2px;
    background: var(--soft);
    border-radius: 8px;
  }
  .line strong {
    font-size: 15px;
  }
  .line button[aria-pressed="true"] {
    color: var(--accent);
    background: var(--paper);
    box-shadow: 0 1px 4px #14224717;
  }
  .commands {
    padding-top: 6px;
    border-top: 1px solid var(--edge);
  }
  .commands button {
    justify-content: flex-start;
    width: 100%;
    font-size: 13px;
    gap: 10px;
    padding: 8px;
  }
  .message {
    color: var(--code);
  }
</style>
