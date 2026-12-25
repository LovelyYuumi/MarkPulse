<script lang="ts">
  import { onMount, mount, unmount } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import type { Tab } from "../documents/tab.svelte";
  import { anchorForHash, lineStarts } from "../documents/navigation";
  import type { Media, Drawing, Options } from "./diagrams/drawing";
  import { patchPaper } from "./patch";
  import { render } from "./render";
  let {
    tab,
    report,
    text,
    prepared,
    options,
    edit,
    allowRemoteGlobal = false,
  }: {
    options: Options;
    edit: (line: number) => void;
    prepared?: string;
    tab: Tab;
    report: (e: unknown) => void;
    text: string;
    allowRemoteGlobal?: boolean;
  } = $props();
  const effectiveRemote = $derived(allowRemoteGlobal || tab.allowRemoteImages);
  const html = $derived(prepared ?? render(text, { allowRemote: effectiveRemote }));
  let article: HTMLElement;
  let paper: HTMLElement;
  let media = $state.raw<Media>();
  let blockedRemote = $state(0);
  let blockedOutside = $state(0);
  const cache = new Map<string, Drawing>();
  const imageCache = new SvelteMap<string, string>();
  const mountedCharts = new WeakMap<Element, ReturnType<typeof mount>>();
  const visibility = new WeakMap<Element, (value: boolean) => void>();
  const observed = new WeakSet<Element>();
  let observer: IntersectionObserver | undefined;
  let alive = true;
  let chartTitleCounter = 0;
  let currentHeading = "";

  function cacheImage(key: string, url: string) {
    if (imageCache.has(key)) return imageCache.get(key)!;
    if (imageCache.size >= 120) {
      const oldestKey = imageCache.keys().next().value!;
      const oldestUrl = imageCache.get(oldestKey)!;
      URL.revokeObjectURL(oldestUrl);
      imageCache.delete(oldestKey);
    }
    imageCache.set(key, url);
    return url;
  }

  function magnify(target: Element) {
    if (target.closest("a,button,dialog")) return;
    const img = target.closest<HTMLImageElement>("img[data-path],img[data-remote-src]");
    if (img && img.naturalWidth)
      media = {
        title: img.alt || "图片",
        url: img.src,
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
    const formula = target.closest<HTMLElement>(".formula")?.querySelector<HTMLElement>(".katex");
    if (formula) {
      const rect = formula.getBoundingClientRect();
      media = {
        title: "数学公式",
        width: Math.max(rect.width, formula.scrollWidth) + 4,
        height: rect.height + 4,
        formula,
      };
    }
  }
  function interactive(node: HTMLElement) {
    if (node.closest("a")) return;
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.setAttribute(
      "aria-label",
      node instanceof HTMLImageElement ? "放大图片 · " + node.alt : "放大数学公式",
    );
  }
  function key(e: KeyboardEvent) {
    if (
      (e.key === " " || e.key === "Enter") &&
      e.target instanceof HTMLElement &&
      e.target.matches("img[data-path],img[data-remote-src],.formula")
    ) {
      e.preventDefault();
      magnify(e.target);
    }
  }

  function enableTaskCheckboxes(root: ParentNode) {
    for (const input of root.querySelectorAll<HTMLInputElement>(
      'li.task > input[type="checkbox"], li.task > p > input[type="checkbox"]',
    )) {
      input.removeAttribute("disabled");
      input.style.cursor = "pointer";
      input.setAttribute("aria-label", input.checked ? "标记为未完成" : "标记为已完成");
    }
  }

  async function toggleTaskCheckbox(input: HTMLInputElement) {
    const li = input.closest<HTMLElement>("li.task");
    const lineNum = Number(li?.dataset.sourceLine);
    if (!lineNum || text !== tab.text) return;
    const starts = lineStarts(tab.text);
    if (lineNum < 1 || lineNum > starts.length) return;
    const lineStart = starts[lineNum - 1];
    const lineEnd = lineNum < starts.length ? starts[lineNum] - 1 : tab.text.length;
    const lineText = tab.text.slice(lineStart, lineEnd);
    const match = lineText.match(/^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\]/);
    if (!match) return;
    const from = lineStart + match[1].length + 1;
    const nextChar = match[2] === " " ? "x" : " ";
    const nextText = tab.text.slice(0, from) + nextChar + tab.text.slice(from + 1);
    input.setAttribute("aria-label", nextChar === "x" ? "标记为未完成" : "标记为已完成");
    if (tab.view) {
      tab.view.dispatch({
        changes: { from, to: from + 1, insert: nextChar },
        userEvent: "input.task",
      });
    } else {
      const { replaceDocument } = await import("../editor/editor");
      replaceDocument(tab, nextText);
    }
  }

  function activate(event: MouseEvent) {
    const target = event.target as Element;
    if (
      target instanceof HTMLInputElement &&
      target.type === "checkbox" &&
      target.closest("li.task")
    ) {
      void toggleTaskCheckbox(target);
      return;
    }
    const button = target.closest("button[data-copy]");
    if (button) {
      const codeText = button.closest(".fence")?.querySelector("code")?.textContent ?? "";
      navigator.clipboard
        .writeText(codeText)
        .then(() => {
          button.textContent = "已复制";
          setTimeout(() => (button.textContent = "复制"), 1400);
        })
        .catch(report);
      return;
    }
    const link = target.closest("a");
    if (!link) {
      magnify(target);
      return;
    }
    event.preventDefault();
    const href = link.getAttribute("href") ?? "";
    if (/^https?:\/\/|^mailto:/i.test(href)) {
      openUrl(href).catch(report);
      return;
    }
    try {
      const [path, ...parts] = href.split("#");
      const anchor = decodeURIComponent(parts.join("#"));
      if (!path) {
        if (!anchorForHash(article, anchor)) report("没有找到对应标题。");
        return;
      }
      invoke("open_link", { key: tab.id, relative: decodeURIComponent(path), anchor }).catch(
        report,
      );
    } catch {
      report("无法识别链接地址。");
    }
  }

  function loadNode(target: Element) {
    if (!alive || !target.isConnected) return;
    if (target instanceof HTMLElement && target.dataset.language?.toLowerCase() === "mermaid") {
      const fence = target.closest<HTMLElement>(".fence");
      if (!fence || mountedCharts.has(fence)) return;
      const source = target.textContent ?? "";
      import("./diagrams/Diagram.svelte")
        .then(({ default: Diagram }) => {
          if (!alive || !fence.isConnected || mountedCharts.has(fence)) return;
          fence.className = "diagram-host";
          fence.setAttribute("data-mermaid-source", source);
          fence.replaceChildren();
          let nearby = $state(true);
          visibility.set(fence, (value) => {
            nearby = value;
          });
          observer?.observe(fence);
          const app = mount(Diagram, {
            target: fence,
            props: {
              get nearby() {
                return nearby;
              },
              source,
              tab,
              line: Number(fence.dataset.sourceLine),
              title: fence.dataset.chartTitle!,
              get options() {
                return options;
              },
              edit: (line: number) => {
                if (text === tab.text) edit(line);
                else report("预览正在更新，请稍后再试。");
              },
              cache,
            },
          });
          mountedCharts.set(fence, app);
        })
        .catch(report);
    } else if (target instanceof HTMLElement && target.classList.contains("formula")) {
      import("./enrich")
        .then(({ typeset }) => (alive ? typeset(target) : undefined))
        .then(() => {
          if (alive) interactive(target);
        })
        .catch(() => {
          if (alive) target.dataset.tip = "无法渲染，已保留源码";
        });
    } else if (target instanceof HTMLImageElement && target.dataset.path) {
      const relative = decodeURIComponent(target.dataset.path);
      const cacheKey = `local:${tab.id}:${relative}`;
      const cached = imageCache.get(cacheKey);
      if (cached) {
        target.src = cached;
        interactive(target);
        return;
      }
      Promise.resolve()
        .then(() =>
          invoke<ArrayBuffer>("image_bytes", {
            key: tab.id,
            relative,
            allowOutside: tab.allowOutsideImages,
          }),
        )
        .then(async (data) => {
          if (!alive) return;
          const blob = /\.svg$/i.test(relative)
            ? await (await import("./diagrams/vector")).localSvg(data)
            : new Blob([data]);
          if (!alive) return;
          const url = cacheImage(cacheKey, URL.createObjectURL(blob));
          target.src = url;
          interactive(target);
        })
        .catch((err) => {
          if (String(err).startsWith("OUTSIDE_DIR:")) {
            blockedOutside++;
            target.alt = target.alt.replace(/（[^）]*）$/, "") + "（位于文档目录外）";
          } else {
            target.alt += "（无法加载）";
          }
        });
    } else if (target instanceof HTMLImageElement && target.dataset.remoteSrc) {
      const remoteUrl = target.dataset.remoteSrc;
      const cacheKey = `remote:${remoteUrl}`;
      const cached = imageCache.get(cacheKey);
      if (cached) {
        target.src = cached;
        interactive(target);
        return;
      }
      invoke<ArrayBuffer>("remote_image_bytes", { key: tab.id, url: remoteUrl })
        .then(async (data) => {
          if (!alive) return;
          const blob = /\.svg(\?|$)/i.test(remoteUrl)
            ? await (await import("./diagrams/vector")).localSvg(data)
            : new Blob([data]);
          if (!alive) return;
          const url = cacheImage(cacheKey, URL.createObjectURL(blob));
          target.src = url;
          interactive(target);
        })
        .catch(() => {
          target.alt += "（远程图片加载失败）";
        });
    } else if (target instanceof HTMLElement && target.dataset.language !== "text") {
      import("./highlight")
        .then(({ colorize }) => {
          if (alive) return colorize(target);
        })
        .catch(report);
    }
  }

  function observeSubtree(el: Element) {
    if (!observer) return;
    enableTaskCheckboxes(el);
    const targets = el.matches?.("img[data-path],img[data-remote-src],code[data-language],.formula")
      ? [el]
      : Array.from(
          el.querySelectorAll("img[data-path],img[data-remote-src],code[data-language],.formula"),
        );
    for (const node of targets) {
      if (observed.has(node)) continue;
      observed.add(node);
      observer.observe(node);
    }
  }

  function cleanupSubtree(el: Element) {
    const hosts = el.classList.contains("diagram-host")
      ? [el]
      : Array.from(el.querySelectorAll(".diagram-host"));
    for (const host of hosts) {
      const app = mountedCharts.get(host);
      if (app) {
        mountedCharts.delete(host);
        void unmount(app);
      }
      observer?.unobserve(host);
    }
    for (const node of el.querySelectorAll(
      "img[data-path],img[data-remote-src],code[data-language],.formula",
    )) {
      observer?.unobserve(node);
    }
  }

  function refreshChartMetadata() {
    currentHeading = "";
    chartTitleCounter = 0;
    for (const el of paper.querySelectorAll<HTMLElement>(
      "h1,h2,h3,h4,h5,h6,code[data-language],.diagram-host",
    )) {
      if (el.classList.contains("diagram-host")) {
        const src = el.getAttribute("data-mermaid-source") ?? "";
        el.dataset.chartLine = el.dataset.sourceLine;
        el.dataset.chartTitle =
          ++chartTitleCounter +
          " · " +
          (src.match(/^\s*title\s+(.+)$/im)?.[1] || currentHeading || "Mermaid");
        continue;
      }
      if (el.tagName !== "CODE") {
        currentHeading = el.textContent ?? "";
        continue;
      }
      if (el.dataset.language?.toLowerCase() !== "mermaid") continue;
      const fence = el.closest<HTMLElement>(".fence");
      if (!fence) continue;
      fence.dataset.chartLine = fence.dataset.sourceLine;
      fence.dataset.chartTitle =
        ++chartTitleCounter +
        " · " +
        (el.textContent?.match(/^\s*title\s+(.+)$/im)?.[1] || currentHeading || "Mermaid");
    }
  }

  function allowOutsideNow() {
    tab.allowOutsideImages = true;
    blockedOutside = 0;
    for (const img of paper.querySelectorAll<HTMLImageElement>("img[data-path]")) {
      if (!img.getAttribute("src")) {
        observed.delete(img);
        loadNode(img);
      }
    }
  }

  $effect(() => {
    const target = tab.hash;
    if (!target || !html) return;
    tab.hash = "";
    requestAnimationFrame(() => {
      if (article?.isConnected && !anchorForHash(article, target)) report("没有找到对应标题。");
    });
  });

  onMount(() => {
    alive = true;
    observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const update = visibility.get(target);
          if (update) {
            update(isIntersecting);
            continue;
          }
          if (!isIntersecting) continue;
          observer?.unobserve(target);
          loadNode(target);
        }
      },
      { root: article, rootMargin: "400px" },
    );
    article.addEventListener("click", activate);
    article.addEventListener("keydown", key);
    if (!tab.split) article.focus({ preventScroll: true });
    article.scrollTop = tab.readTop;
    return () => {
      alive = false;
      article.removeEventListener("click", activate);
      article.removeEventListener("keydown", key);
      if (paper) cleanupSubtree(paper);
      observer?.disconnect();
      observer = undefined;
      for (const url of imageCache.values()) URL.revokeObjectURL(url);
      imageCache.clear();
    };
  });

  $effect(() => {
    const markup = html;
    if (!paper) return;
    if (!text) {
      cleanupSubtree(paper);
      patchPaper(paper, '<p class="empty">这份文档还是空的。切换到源码开始写作。</p>', {
        onRemove: cleanupSubtree,
        onMount: observeSubtree,
      });
      blockedRemote = 0;
      blockedOutside = 0;
      return;
    }
    patchPaper(paper, markup, {
      onRemove: cleanupSubtree,
      onMount: observeSubtree,
    });
    refreshChartMetadata();
    observeSubtree(paper);
    blockedRemote = effectiveRemote
      ? 0
      : paper.querySelectorAll('.image-fallback[data-remote-blocked="1"]').length;
  });
</script>

<article
  class="reader markdown-reader"
  class:white-sheet={tab.whiteSheet && !tab.split}
  bind:this={article}
  tabindex="-1"
  onscroll={() => (tab.readTop = article.scrollTop)}
>
  {#if blockedRemote > 0}
    <div class="privacy-banner" role="status">
      <span>文档包含 {blockedRemote} 张远程 HTTPS 图片，已默认拦截以保护隐私。</span>
      <button onclick={() => (tab.allowRemoteImages = true)}>仅此文档允许加载</button>
    </div>
  {/if}
  {#if blockedOutside > 0}
    <div class="privacy-banner" role="status">
      <span>文档包含 {blockedOutside} 张位于当前目录外的本地图片，已默认拦截。</span>
      <button onclick={allowOutsideNow}>仅此文档允许加载</button>
    </div>
  {/if}
  <div class="paper" bind:this={paper}></div>
</article>

{#if media}
  {#await import("./diagrams/Viewer.svelte") then module}
    <module.default {media} close={() => (media = undefined)} />
  {/await}
{/if}

<style>
  article :global(:is(img[data-path], img[data-remote-src], .formula)[role="button"]) {
    cursor: zoom-in;
  }
  article
    :global(:is(img[data-path], img[data-remote-src], .formula)[role="button"]:focus-visible) {
    outline: 2px solid var(--accent);
  }
  .privacy-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    width: min(100%, calc(var(--width, 760px) + 128px));
    margin: 0 auto 12px;
    padding: 8px 14px;
    border-radius: 10px;
    border: 1px solid var(--edge);
    background: var(--tint);
    color: var(--ink);
    font-size: 12.5px;
  }
  .privacy-banner button {
    padding: 4px 10px;
    border-radius: 7px;
    color: var(--accent);
    background: var(--paper);
    border: 1px solid var(--edge);
    font-weight: 550;
  }
</style>
