<script lang="ts">
  import { onMount, mount, unmount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import type { Tab } from "../documents/tab.svelte";
  import { anchorForHash } from "../documents/navigation";
  import type { Media, Drawing, Options } from "./diagrams/drawing";
  import { render } from "./render";
  let {
    tab,
    report,
    text,
    prepared,
    options,
    edit,
  }: {
    options: Options;
    edit: (line: number) => void;
    prepared?: string;
    tab: Tab;
    report: (e: unknown) => void;
    text: string;
  } = $props();
  const html = $derived(prepared ?? render(text));
  let article: HTMLElement;
  let media = $state.raw<Media>();
  const cache = new Map<string, Drawing>();
  function magnify(target: Element) {
    if (target.closest("a,button,dialog")) return;
    const img = target.closest<HTMLImageElement>("img[data-path]");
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
      e.target.matches("img[data-path],.formula")
    ) {
      e.preventDefault();
      magnify(e.target);
    }
  }

  function activate(event: MouseEvent) {
    const target = event.target as Element;
    const button = target.closest("button[data-copy]");
    if (button) {
      const text = button.closest(".fence")?.querySelector("code")?.textContent ?? "";
      navigator.clipboard
        .writeText(text)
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
  $effect(() => {
    const target = tab.hash;
    if (!target || !html) return;
    tab.hash = "";
    requestAnimationFrame(() => {
      if (article?.isConnected && !anchorForHash(article, target)) report("没有找到对应标题。");
    });
  });

  onMount(() => {
    article.addEventListener("click", activate);
    article.addEventListener("keydown", key);
    if (!tab.split) article.focus({ preventScroll: true });
    article.scrollTop = tab.readTop;
    return () => {
      article.removeEventListener("click", activate);
      article.removeEventListener("keydown", key);
    };
  });
  $effect(() => {
    if (!html) return;
    const urls: string[] = [];
    const mounted: ReturnType<typeof mount>[] = [];
    let title = "",
      index = 0;
    for (const el of article.querySelectorAll<HTMLElement>(
      "h1,h2,h3,h4,h5,h6,code[data-language]",
    )) {
      if (el.tagName !== "CODE") {
        title = el.textContent ?? "";
        continue;
      }
      if (el.dataset.language?.toLowerCase() !== "mermaid") continue;
      const fence = el.closest<HTMLElement>(".fence")!;
      fence.dataset.chartLine = fence.dataset.sourceLine;
      fence.dataset.chartTitle =
        ++index + " · " + (el.textContent?.match(/^\s*title\s+(.+)$/im)?.[1] || title || "Mermaid");
    }
    let active = true;

    // Keep the layout of visited diagrams, but only refresh ones near the viewport.
    const visibility = new WeakMap<Element, (value: boolean) => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const update = visibility.get(target);
          if (update) {
            update(isIntersecting);
            continue;
          }
          if (!isIntersecting) continue;
          observer.unobserve(target);
          if (!active || !target.isConnected) continue;
          if (
            target instanceof HTMLElement &&
            target.dataset.language?.toLowerCase() === "mermaid"
          ) {
            const fence = target.closest<HTMLElement>(".fence")!;
            const source = target.textContent ?? "";
            import("./diagrams/Diagram.svelte")
              .then(({ default: Diagram }) => {
                if (!active || !fence.isConnected) return;
                fence.className = "diagram-host";
                fence.replaceChildren();
                let nearby = $state(true);
                visibility.set(fence, (value) => {
                  nearby = value;
                });
                observer.observe(fence);
                mounted.push(
                  mount(Diagram, {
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
                  }),
                );
              })
              .catch(report);
          } else if (target instanceof HTMLElement && target.classList.contains("formula")) {
            import("./enrich")
              .then(({ typeset }) => (active ? typeset(target) : undefined))
              .then(() => {
                if (active) interactive(target);
              })
              .catch(() => {
                if (active) target.dataset.tip = "无法渲染，已保留源码";
              });
          } else if (target instanceof HTMLImageElement) {
            Promise.resolve()
              .then(() =>
                invoke<ArrayBuffer>("image_bytes", {
                  key: tab.id,
                  relative: decodeURIComponent(target.dataset.path!),
                }),
              )
              .then(async (data) => {
                if (!active) return;
                const blob = /\.svg$/i.test(decodeURIComponent(target.dataset.path!))
                  ? await (await import("./diagrams/vector")).localSvg(data)
                  : new Blob([data]);
                if (!active) return;
                const url = URL.createObjectURL(blob);
                urls.push(url);
                target.src = url;
                interactive(target);
              })
              .catch(() => (target.alt += "（无法加载）"));
          } else if (target instanceof HTMLElement && target.dataset.language !== "text") {
            import("./highlight")
              .then(({ colorize }) => {
                if (active) return colorize(target);
              })
              .catch(report);
          }
        }
      },
      { root: article, rootMargin: "400px" },
    );
    article
      .querySelectorAll("img[data-path],code[data-language],.formula")
      .forEach((node) => observer.observe(node));
    return () => {
      active = false;

      observer.disconnect();
      for (const app of mounted) void unmount(app);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  });
</script>

<article
  class="reader markdown-reader"
  class:white-sheet={tab.whiteSheet && !tab.split}
  bind:this={article}
  tabindex="-1"
  onscroll={() => (tab.readTop = article.scrollTop)}
>
  <div class="paper">
    {#if text}
      {@html html}
    {:else}
      <p class="empty">这份文档还是空的。切换到源码开始写作。</p>
    {/if}
  </div>
</article>

{#if media}
  {#await import("./diagrams/Viewer.svelte") then module}
    <module.default {media} close={() => (media = undefined)} />
  {/await}
{/if}

<style>
  article :global(:is(img[data-path], .formula)[role="button"]) {
    cursor: zoom-in;
  }
  article :global(:is(img[data-path], .formula)[role="button"]:focus-visible) {
    outline: 2px solid var(--accent);
  }
</style>
