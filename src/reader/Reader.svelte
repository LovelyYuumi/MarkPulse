<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import type { Tab } from "../documents/tab.svelte";
  import { render } from "./render";
  let { tab, report }: { tab: Tab; report: (e: unknown) => void } = $props();
  const html = $derived(render(tab.text));
  let article: HTMLElement;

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
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      const hash = decodeURIComponent(href.slice(1));
      const heading = [...article.querySelectorAll("h1,h2,h3,h4,h5,h6")].find(
        (h) => h.textContent?.toLowerCase().replace(/\s+/g, "-") === hash,
      );
      (document.getElementById(hash) ?? heading)?.scrollIntoView();
    } else if (/^https?:\/\/|^mailto:/i.test(href)) {
      openUrl(href).catch(report);
    } else report("请从文件菜单打开本地链接。");
  }

  onMount(() => {
    const urls: string[] = [];
    let active = true;
    article.addEventListener("click", activate);
    article.focus({ preventScroll: true });
    article.scrollTop = tab.readTop;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(target);
          if (target instanceof HTMLImageElement) {
            Promise.resolve()
              .then(() =>
                invoke<ArrayBuffer>("image_bytes", {
                  key: tab.id,
                  relative: decodeURIComponent(target.dataset.path!),
                }),
              )
              .then((data) => {
                if (!active) return;
                const url = URL.createObjectURL(new Blob([data]));
                urls.push(url);
                target.src = url;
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
      .querySelectorAll("img[data-path],code[data-language]")
      .forEach((node) => observer.observe(node));
    return () => {
      active = false;
      article.removeEventListener("click", activate);
      observer.disconnect();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  });
</script>

<article
  class="reader"
  bind:this={article}
  tabindex="-1"
  onscroll={() => (tab.readTop = article.scrollTop)}
>
  <div class="paper">
    {#if tab.text}
      {@html html}
    {:else}
      <p class="empty">这份文档还是空的。切换到源码开始写作。</p>
    {/if}
  </div>
</article>
