<script lang="ts">
  import { SvelteMap } from "svelte/reactivity";
  import { onMount, tick, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import {
    getDocument,
    GlobalWorkerOptions,
    type PDFDocumentProxy,
    type PDFPageProxy,
  } from "pdfjs-dist/legacy/build/pdf.mjs";
  import {
    ChevronUp,
    ChevronDown,
    X,
    Search,
    FileWarning,
    CaseSensitive,
    History,
  } from "lucide-svelte";
  import type { Tab } from "../documents/tab.svelte";
  import type { Match } from "../commands/find";
  import { pdfMatches } from "./pdfSearch";
  import { pageScale, validPage } from "./pdf";
  import { highlightPage, observePages } from "./pdfSurface";
  import "./pdf.css";

  let { tab, previous = "" }: { tab: Tab; previous?: string } = $props();
  type Size = { width: number; height: number };
  type Hit = Match & { page: number };
  let pdf = $state.raw<PDFDocumentProxy>();
  let error = $state("");
  let originals = $state<Size[]>([]);
  const sizes = $derived(
    tab.rotation % 180
      ? originals.map(({ width, height }) => ({ width: height, height: width }))
      : originals,
  );
  type Bookmark = { title: string; dest: string | unknown[] | null; depth: number };
  let outline = $state.raw<Bookmark[]>();
  let outlineError = $state("");
  $effect(() => {
    const doc = pdf;
    if (!doc || !tab.pdfSidebar || !tab.bookmarks || outline || outlineError) return;
    let cancelled = false;
    doc
      .getOutline()
      .then((items) => {
        if (cancelled) return;
        const data: Bookmark[] = [];
        function collect(nodes: typeof items, depth = 0) {
          if (depth > 16) return;
          for (const node of nodes ?? []) {
            if (data.length >= 5000) return;
            data.push({ title: node.title, dest: node.dest, depth });
            collect(node.items, depth + 1);
          }
        }
        collect(items);
        outline = data;
      })
      .catch(() => {
        if (!cancelled) outlineError = "无法读取书签";
      });
    return () => {
      cancelled = true;
    };
  });
  async function follow(dest: Bookmark["dest"]) {
    const doc = pdf;
    if (!doc || !dest) return;
    try {
      const ref = (typeof dest === "string" ? await doc.getDestination(dest) : dest)?.[0];
      if (ref == null) throw Error();
      const index =
        typeof ref === "number"
          ? ref
          : await doc.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
      if (!disposed) gotoPage(index + 1);
    } catch {
      outlineError = "书签指向的页面不可用";
    }
  }
  let reader: HTMLElement;
  let stack = $state<HTMLElement>(),
    rail = $state<HTMLElement>();
  let width = $state(0),
    height = $state(0);
  const query = $derived(tab.query);
  let preview = false,
    confirmed = false;
  let searching = $state(false);
  let results = $state.raw<Hit[]>([]),
    selected = $state(0);
  let input = $state<HTMLInputElement>();
  let disposed = false,
    frame = 0;
  const { surface, disconnect } = observePages();
  const base = 4 / 3;
  const thumbWidth = 112;
  const zoom = $derived(tab.pdfZoom);
  const scales = $derived(
    sizes.map((size) => pageScale(zoom, tab.layout === 2 ? (width + 18) / 2 : width, height, size)),
  );

  function sizeOf(page: PDFPageProxy) {
    const { width, height } = page.getViewport({ scale: base });
    if (!Number.isFinite(width + height) || Math.min(width, height) <= 0)
      throw Error("页面尺寸无效");
    return { width, height };
  }
  function measured(index: number, sheet: PDFPageProxy) {
    const size = sizeOf(sheet);
    if (originals[index]?.width !== size.width || originals[index]?.height !== size.height)
      originals[index] = size;
  }
  function pageNode(n: number) {
    return stack?.children[n - 1] as HTMLElement | undefined;
  }
  // A short final spread can clamp several distinct page targets to the same scroll position.
  // Only infer a new page after the user actually moves vertically.
  let requestedTop: number | undefined;
  function place(top: number) {
    reader.scrollTop = top;
    requestedTop = reader.scrollTop;
    scroll();
  }
  function gotoPage(n: number) {
    if (!sizes.length) return;
    const page = validPage(n, sizes.length);
    const el = pageNode(page);
    if (!el) return;
    tab.pdfPage = page;
    tab.pdfOffset = 0;
    place(tab.layout === 1 ? 0 : el.offsetTop - 16);
  }
  function scroll() {
    if (frame || !sizes.length) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!reader.clientHeight || !reader.clientWidth || !stack) return;
      if (tab.layout !== 1 && reader.scrollTop !== requestedTop) {
        requestedTop = undefined;
        const focus = reader.scrollTop + reader.clientHeight * 0.42;
        let lo = 1,
          hi = sizes.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if ((pageNode(mid)?.offsetTop ?? Infinity) <= focus) lo = mid;
          else hi = mid - 1;
        }
        tab.pdfPage =
          reader.scrollTop > 0 && reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1
            ? sizes.length
            : tab.layout !== 2 || lo % 2
              ? lo
              : tab.pdfPage === lo
                ? lo
                : lo - 1;
      }
      const current = pageNode(tab.pdfPage);
      if (current?.offsetHeight)
        tab.pdfOffset = (reader.scrollTop + 16 - current.offsetTop) / current.offsetHeight;
      tab.readTop = reader.scrollTop;
    });
  }
  $effect(() => {
    const current = tab.pdfPage;
    if (scales[current - 1]) tab.pdfScale = scales[current - 1];
    if (tab.pdfSidebar && !tab.bookmarks && sizes.length) {
      tick().then(() => {
        const thumb = rail?.querySelector('[data-thumbnail="' + current + '"]') as
          HTMLElement | undefined;
        if (!thumb || !rail) return;
        if (
          thumb.offsetTop < rail.scrollTop + 45 ||
          thumb.offsetTop + thumb.offsetHeight > rail.scrollTop + rail.clientHeight
        )
          rail.scrollTop = thumb.offsetTop - (rail.clientHeight - thumb.offsetHeight) / 2;
      });
    }
  });
  // Preserve the point being read across zoom, sidebar and window size changes.
  $effect.pre(() => {
    const layout = tab.layout;
    if (!scales.length) return;
    untrack(() => {
      const page = tab.pdfPage;
      const old = pageNode(page);
      const ratio = old?.offsetHeight
        ? (reader.scrollTop + 16 - old.offsetTop) / old.offsetHeight
        : 0;
      const x = (reader.scrollLeft + reader.clientWidth / 2) / Math.max(1, reader.scrollWidth);
      tick().then(() => {
        const el = pageNode(page);
        if (!el || disposed || tab.pdfPage !== page || tab.layout !== layout) return;
        place(el.offsetTop - 16 + ratio * el.offsetHeight);
        reader.scrollLeft = x * reader.scrollWidth - reader.clientWidth / 2;
        mark();
      });
    });
  });

  const byPage = new SvelteMap<number, Hit[]>();
  const pageTextCache = new SvelteMap<number, string>();
  let pendingHit: Hit | undefined;
  function markPage(page: number) {
    const sheet = pageNode(page);
    const current = results[selected];
    if (!sheet || !current || !sheet.querySelector(".pdf-text")) return;
    const scroll = pendingHit === current && page === current.page;
    highlightPage(sheet, byPage.get(page) ?? [], current, scroll);
    if (scroll) pendingHit = undefined;
  }
  function mark() {
    for (const layer of stack?.querySelectorAll(".pdf-page > .pdf-text") ?? []) {
      markPage(Number(layer.parentElement?.dataset.page));
    }
  }
  function selectHit(n: number, commit = true) {
    if (commit) confirmed = true;
    if (!results.length) return;
    selected = (n + results.length) % results.length;
    tab.matchIndex = selected;
    pendingHit = results[selected];
    gotoPage(results[selected].page);
    mark();
  }
  $effect(() => {
    const doc = pdf,
      term = query.trim(),
      sensitive = tab.sensitive,
      open = tab.pdfFind;
    results = [];
    pendingHit = undefined;
    byPage.clear();
    selected = 0;
    searching = false;
    stack?.querySelectorAll(".pdf-hit").forEach((el) => el.remove());
    if (!open || !doc || !term) return;
    let cancelled = false;
    searching = true;
    const timer = setTimeout(async () => {
      const hits: Hit[] = [];
      try {
        for (let i = 1; i <= doc.numPages; i++) {
          let text = pageTextCache.get(i);
          if (text === undefined) {
            const page = await doc.getPage(i);
            if (cancelled) return;
            const content = await page.getTextContent();
            if (cancelled) return;
            text = content.items.map((item) => ("str" in item ? item.str : "")).join("");
            pageTextCache.set(i, text);
          }
          for (const m of pdfMatches(text, term, sensitive)) {
            hits.push({ ...m, page: i });
            if (hits.length >= 10000) break;
          }
          if (hits.length >= 10000) break;
        }
        for (const hit of hits) {
          const page = byPage.get(hit.page);
          if (page) page.push(hit);
          else byPage.set(hit.page, [hit]);
        }
        results = hits;
        if (preview) selectHit(0, false);
        else {
          selected = Math.min(tab.matchIndex, Math.max(0, hits.length - 1));
          mark();
        }
      } catch {
        if (!cancelled) results = [];
      } finally {
        if (!cancelled) searching = false;
      }
    }, 170);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  $effect(() => {
    if (tab.pdfFind) {
      untrack(() => {
        tab.pdfSearchStart ??= {
          page: tab.pdfPage,
          top: reader.scrollTop,
          left: reader.scrollLeft,
        };
      });
      tick().then(() => {
        input?.focus();
        input?.select();
      });
    } else {
      tab.pdfSearchStart = undefined;
      preview = false;
      confirmed = false;
    }
  });
  function cancel() {
    const start = tab.pdfSearchStart;
    if (start && preview && !confirmed) {
      gotoPage(start.page);
      tick().then(() => {
        if (!disposed) {
          place(start.top);
          reader.scrollLeft = start.left;
        }
      });
    }
  }
  function navigate(direction: number) {
    if (!results.length) return;
    selectHit(selected + (preview || confirmed ? direction : 0));
  }
  function begin() {
    const sel = window.getSelection();
    if (
      sel?.anchorNode &&
      reader.contains(sel.anchorNode) &&
      sel.toString().trim() &&
      sel.toString().length <= 160
    ) {
      tab.query = sel.toString();
      tab.matchIndex = 0;
    }
  }
  let lastTurn = 0;
  function turn(e: WheelEvent) {
    if (tab.layout !== 1 || Math.abs(e.deltaY) < 3) return;
    const down = e.deltaY > 0;
    const edge = down
      ? reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1
      : reader.scrollTop <= 0;
    if (edge && performance.now() - lastTurn > 350) {
      lastTurn = performance.now();
      gotoPage(tab.pdfPage + (down ? 1 : -1));
    }
  }
  function wheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return turn(e);
    e.preventDefault();
    tab.pdfZoom = Math.min(4, Math.max(0.25, tab.pdfScale * Math.exp(-e.deltaY * 0.01)));
  }
  function wheelZoom(node: HTMLElement) {
    const listeners = new AbortController();
    const opts = { signal: listeners.signal, passive: false };
    let start = 1;
    node.addEventListener("wheel", wheel, opts);
    node.addEventListener("dblclick", () => (tab.pdfZoom = tab.pdfZoom === 0 ? -1 : 0), opts);
    node.addEventListener("pointerdown", () => (confirmed = true), opts);
    node.addEventListener(
      "gesturestart",
      (e) => {
        e.preventDefault();
        start = tab.pdfScale;
      },
      opts,
    );
    node.addEventListener(
      "gesturechange",
      (e) => {
        e.preventDefault();
        const scale = (e as Event & { scale: number }).scale;
        if (Number.isFinite(scale)) tab.pdfZoom = Math.max(0.25, Math.min(4, start * scale));
      },
      opts,
    );
    node.addEventListener("gestureend", (e) => e.preventDefault(), opts);
    return { destroy: () => listeners.abort() };
  }

  onMount(() => {
    const root = new URL("pdf/", document.baseURI).href;
    GlobalWorkerOptions.workerSrc = root + "worker.js";
    let task: ReturnType<typeof getDocument> | undefined;
    const initialPage = tab.pdfPage,
      offset = tab.pdfOffset;
    const resize = new ResizeObserver(() => {
      // A minimized WebView can momentarily report a zero-size viewport.
      if (!reader.clientWidth || !reader.clientHeight) return;
      width = reader.clientWidth;
      height = reader.clientHeight;
    });
    resize.observe(reader);
    width = reader.clientWidth;
    height = reader.clientHeight;
    if (!tab.pdfFind) reader.focus({ preventScroll: true });
    tab.pdfGoto = gotoPage;
    tab.pdfFindFocus = begin;
    tab.pdfCancel = cancel;
    async function load() {
      const bytes = await invoke<ArrayBuffer>("pdf_bytes", { key: tab.id });
      if (disposed) return;
      task = getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: root + "cmaps/",
        standardFontDataUrl: root + "standard_fonts/",
        wasmUrl: root + "wasm/",
        iccUrl: root + "iccs/",
        useWorkerFetch: false,
        useWasm: false,
        enableXfa: false,
        canvasMaxAreaInBytes: 32000000,
      });
      const doc = await task.promise;
      if (disposed) return;
      if (doc.numPages > 5000) throw Error("PDF 超过 5,000 页，建议使用系统阅读器。");
      const size = sizeOf(await doc.getPage(1));
      if (disposed) return;
      pdf = doc;
      originals = Array.from({ length: doc.numPages }, () => size);
      tab.knownPages = doc.numPages;
      tab.pdfCount = doc.numPages;
      await tick();
      if (disposed) return;
      gotoPage(initialPage);
      await tick();
      const current = pageNode(tab.pdfPage);
      if (!disposed && offset && current && initialPage <= doc.numPages)
        place(current.offsetTop - 16 + offset * current.offsetHeight);
    }
    load().catch((e) => {
      if (disposed) return;
      error =
        e?.name === "PasswordException"
          ? "此 PDF 需要密码，请先用系统阅读器解锁。"
          : e?.name === "InvalidPDFException"
            ? "文件损坏或 PDF 结构无效。"
            : String(e);
    });
    return () => {
      disposed = true;
      tab.pdfGoto = undefined;
      tab.pdfCancel = undefined;
      tab.pdfFindFocus = undefined;
      tab.pdfCount = 0;
      pageTextCache.clear();
      resize.disconnect();
      disconnect();
      cancelAnimationFrame(frame);
      void task?.destroy();
    };
  });
</script>

<div class="pdf-view">
  {#if tab.pdfSidebar && pdf}
    <aside class="pdf-rail" aria-label={tab.bookmarks ? "书签列表" : "缩略图列表"} bind:this={rail}>
      <div class="rail-tabs">
        <button
          aria-pressed={!tab.bookmarks}
          onclick={() => {
            tab.bookmarks = false;
          }}>缩略图</button
        >
        <button
          aria-pressed={tab.bookmarks}
          onclick={() => {
            tab.bookmarks = true;
            if (rail) rail.scrollTop = 0;
          }}>书签</button
        >
      </div>
      {#if tab.bookmarks}
        {#if outlineError || !outline?.length}<p>
            {outlineError || (outline ? "此文件没有书签" : "读取书签中…")}
          </p>{/if}
        {#each outline ?? [] as item (item)}
          <button
            class="bookmark"
            style:padding-left={10 + Math.min(item.depth, 5) * 9 + "px"}
            disabled={!item.dest}
            onclick={() => follow(item.dest)}>{item.title}</button
          >
        {/each}
      {:else}
        {#each sizes as size, index (index)}
          {@const scale = thumbWidth / size.width}
          <button
            aria-label={"第 " + (index + 1) + " 页"}
            data-thumbnail={index + 1}
            aria-current={tab.pdfPage === index + 1 ? "page" : undefined}
            onclick={() => {
              gotoPage(index + 1);
              reader.focus({ preventScroll: true });
            }}
          >
            <span
              class="pdf-thumb"
              style:width={thumbWidth + "px"}
              style:height={size.height * scale + "px"}
              use:surface={{
                pdf,
                page: index + 1,
                scale: scale * base,
                rotation: tab.rotation,
                thumb: true,
                measured,
                ready: () => {},
              }}
            ></span>
            {index + 1}
          </button>
        {/each}{/if}
    </aside>
  {/if}
  <div
    class="reader pdf-scroll"
    tabindex="-1"
    role="region"
    aria-label="PDF 只读预览"
    bind:this={reader}
    onscroll={scroll}
    use:wheelZoom
  >
    {#if error}<div class="pdf-message" role="alert">
        <FileWarning size={28} />无法预览 PDF
        <p>{error}</p>
      </div>
    {:else if !pdf}<p class="pdf-message" role="status">正在打开 PDF…</p>
    {:else}
      <div bind:this={stack} class="pdf-stack" class:spread={tab.layout === 2}>
        {#each sizes as size, index (index)}
          {@const scale = scales[index]}
          <div
            role="group"
            aria-label={"第 " + (index + 1) + " 页，共 " + sizes.length + " 页"}
            class="pdf-page"
            data-page={index + 1}
            class:skipped={tab.layout === 1 && tab.pdfPage !== index + 1}
            style:width={size.width * scale + "px"}
            style:height={size.height * scale + "px"}
            use:surface={{
              pdf,
              page: index + 1,
              scale: scale * base,
              rotation: tab.rotation,
              thumb: false,
              measured,
              ready: () => {
                markPage(index + 1);
              },
            }}
          ></div>
        {/each}
      </div>
    {/if}
  </div>
  {#if tab.pdfFind}
    <div class="pdf-find">
      <Search size={15} />
      <input
        bind:this={input}
        bind:value={tab.query}
        oninput={() => {
          preview = true;
          confirmed = false;
          tab.matchIndex = 0;
        }}
        aria-label="在 PDF 中查找"
        placeholder="在 PDF 中查找"
        onkeydown={(e) => {
          if (e.key === "Enter" && !e.isComposing) navigate(e.shiftKey ? -1 : 1);
        }}
      />
      {#if previous && previous !== tab.query}<button
          class="icon"
          aria-label="复用上次查找"
          data-tip="复用上次查找"
          onclick={() => {
            tab.query = previous;
            preview = true;
            confirmed = false;
            tab.matchIndex = 0;
            input?.focus();
          }}><History size={14} /></button
        >{/if}
      <button
        class="icon"
        aria-label="区分大小写"
        data-tip="区分大小写"
        aria-pressed={tab.sensitive}
        onclick={() => {
          tab.sensitive = !tab.sensitive;
          preview = true;
          confirmed = false;
          tab.matchIndex = 0;
        }}><CaseSensitive size={15} /></button
      >
      <span aria-live="polite"
        >{searching
          ? "查找中"
          : results.length
            ? selected + 1 + " / " + results.length
            : query
              ? "无结果"
              : ""}</span
      >
      <button
        class="icon"
        aria-label="上一个结果"
        disabled={!results.length}
        onclick={() => navigate(-1)}><ChevronUp size={15} /></button
      >
      <button
        class="icon"
        aria-label="下一个结果"
        disabled={!results.length}
        onclick={() => navigate(1)}><ChevronDown size={15} /></button
      >
      <button
        class="icon"
        aria-label="关闭 PDF 查找"
        onclick={() => {
          tab.pdfFind = false;
          reader.focus();
        }}><X size={14} /></button
      >
    </div>
  {/if}
</div>
