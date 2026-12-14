<script lang="ts">
  import {
    PanelLeft,
    Settings2,
    Minus,
    Plus,
    Search,
    MoveHorizontal,
    Scan,
    ChevronLeft,
    ChevronRight,
  } from "lucide-svelte";
  import type { Tab } from "../documents/tab.svelte";
  import { pdfZoom } from "../reader/pdf";
  let { tab, options, find }: { tab: Tab; options: (event: MouseEvent) => void; find: () => void } =
    $props();
  function go(input: HTMLInputElement) {
    if (input.value.trim()) tab.pdfGoto?.(Number(input.value));
    input.value = String(tab.pdfPage);
  }
</script>

<div class="pdf-tools">
  <button
    class="icon"
    aria-label="页面缩略图"
    data-tip={tab.pdfSidebar ? "隐藏侧栏" : "显示侧栏"}
    aria-pressed={tab.pdfSidebar}
    onclick={() => (tab.pdfSidebar = !tab.pdfSidebar)}><PanelLeft size={17} /></button
  >
  <div class="pages">
    <button
      class="step"
      aria-label="上一页"
      disabled={tab.pdfPage <= 1}
      onclick={() => tab.pdfGoto?.(tab.pdfPage - 1)}><ChevronLeft size={14} /></button
    >
    <input
      aria-label="页码"
      data-tip="输入页码，回车跳转"
      inputmode="numeric"
      value={tab.pdfPage}
      size={Math.max(2, String(tab.pdfCount).length)}
      onfocus={(e) => e.currentTarget.select()}
      onkeydown={(e) => {
        if (e.key === "Enter") {
          go(e.currentTarget);
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.currentTarget.value = String(tab.pdfPage);
          e.currentTarget.blur();
        }
      }}
      onblur={(e) => (e.currentTarget.value = String(tab.pdfPage))}
    />
    <span>/ {tab.pdfCount || "–"}</span>
    <button
      class="step"
      aria-label="下一页"
      disabled={tab.pdfPage >= tab.pdfCount}
      onclick={() => tab.pdfGoto?.(tab.pdfPage + 1)}><ChevronRight size={14} /></button
    >
  </div>
  <div class="zoom">
    <button
      aria-label="缩小 PDF"
      data-command="smaller"
      disabled={tab.pdfScale <= 0.25}
      onclick={() => pdfZoom(tab, "smaller")}><Minus size={15} /></button
    >
    <button
      class="scale"
      aria-label="实际大小"
      data-command="reset"
      onclick={() => pdfZoom(tab, "reset")}>{Math.round(tab.pdfScale * 100)}%</button
    >
    <button
      aria-label="放大 PDF"
      data-command="larger"
      disabled={tab.pdfScale >= 4}
      onclick={() => pdfZoom(tab, "larger")}><Plus size={15} /></button
    >
  </div>
  <button
    class="icon"
    data-hint="也可双击页面切换"
    aria-label={tab.pdfZoom === 0 ? "适合整页" : "适合宽度"}
    onclick={() => (tab.pdfZoom = tab.pdfZoom === 0 ? -1 : 0)}
    >{#if tab.pdfZoom === 0}<Scan size={16} />{:else}<MoveHorizontal size={16} />{/if}</button
  >
  <button
    class="icon search"
    aria-label="查找 PDF"
    data-command="find"
    aria-pressed={tab.pdfFind}
    onclick={find}><Search size={16} /></button
  >
  <button class="icon more" aria-label="PDF 显示选项" data-hint="布局、旋转与书签" onclick={options}
    ><Settings2 size={17} /></button
  >
</div>

<style>
  .pdf-tools,
  .pages,
  .zoom {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .pages {
    color: var(--muted);
  }
  input {
    background: var(--paper);
    color: var(--ink);
    border: 1px solid var(--edge);
    border-radius: 6px;
    padding: 3px 0;
    width: 4ch;
    text-align: center;
    font: inherit;
    outline-color: var(--accent);
  }
  .zoom {
    gap: 0;
    padding: 1px;
    border-radius: 20px;
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--edge);
  }
  button:not(.icon) {
    height: 27px;
    width: 28px;
    border-radius: 15px;
  }
  button.step {
    width: 20px;
  }
  button.scale {
    width: 46px;
  }
  @media (max-width: 830px) {
    button.step,
    .search {
      display: none;
    }
  }
  @media (max-width: 650px) {
    .pdf-tools {
      gap: 2px;
    }
    .zoom button.scale {
      display: none;
    }
    .pages {
      gap: 1px;
    }
  }
  @media (max-width: 555px) {
    .zoom {
      display: none;
    }
  }
</style>
