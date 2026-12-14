<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { ArrowUpCircle, ExternalLink, X } from "lucide-svelte";
  import { version } from "../../package.json";
  let {
    manual,
    checkNow,
    close,
    blocked,
  }: { manual: boolean; checkNow: boolean; close: () => void; blocked: boolean } = $props();
  interface Settings {
    automatic: boolean;
    checked: number;
    skipped: string;
  }
  let settings = $state<Settings>({ automatic: true, checked: 0, skipped: "" });
  let latest = $state(""),
    error = $state(""),
    checking = $state(false),
    done = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let started = false;
  function apply(next: Settings) {
    if (!next) return;
    settings = next;
    if (!manual && (!next.automatic || latest === next.skipped)) latest = "";
  }
  async function configure(patch: { automatic?: boolean; skip?: string }) {
    error = "";
    try {
      apply(await invoke<Settings>("update_settings", patch));
      return true;
    } catch (e) {
      error = String(e);
      return false;
    }
  }
  async function check(explicit: boolean) {
    if (
      checking ||
      (!explicit &&
        (!settings.automatic || document.hidden || !document.hasFocus() || manual || latest))
    )
      return;
    checking = true;
    error = "";
    done = false;
    try {
      const result = await invoke<string | null>("check_updates", { manual: explicit });
      if (
        result &&
        /^\d+\.\d+\.\d+$/.test(result) &&
        (explicit || (settings.automatic && settings.skipped !== result))
      )
        latest = result;
      else if (explicit) latest = "";
      done = explicit && manual;
    } catch (e) {
      if (explicit || manual) error = String(e);
    } finally {
      checking = false;
    }
  }
  function dismiss() {
    latest = "";
    error = "";
    done = false;
    if (manual) close();
  }
  function release() {
    const url =
      "https://github.com/LovelyYuumi/MarkPulse/releases/" + (latest ? "tag/v" + latest : "latest");
    openUrl(url).catch(() => (error = "无法打开浏览器，请前往 MarkPulse 的 GitHub 发布页。"));
  }
  async function skip() {
    if (await configure({ skip: latest })) dismiss();
  }
  $effect(() => {
    if (manual && dialog && !dialog.open) {
      dialog.showModal();
      dialog.focus();
      if (checkNow) untrack(() => check(true));
    }
  });
  onMount(() => {
    const off = listen<Settings>("update-settings", (e) => apply(e.payload));
    invoke<Settings>("update_settings")
      .then(apply)
      .catch(() => {});
    const wake = () => {
      if (started) check(false);
    };
    const delay = setTimeout(() => {
      started = true;
      wake();
    }, 6500);
    const timer = setInterval(wake, 3600000);
    window.addEventListener("focus", wake);
    return () => {
      clearTimeout(delay);
      clearInterval(timer);
      window.removeEventListener("focus", wake);
      off.then((fn) => fn());
    };
  });
</script>

{#snippet actions()}
  <div class="controls">
    <button onclick={skip}>跳过此版本</button><button onclick={dismiss}>稍后提醒</button>
    <button class="primary" onclick={release}>查看更新<ExternalLink size={13} /></button>
  </div>
{/snippet}
{#if manual}
  <dialog
    bind:this={dialog}
    aria-label="版本更新"
    oncancel={(e) => {
      e.preventDefault();
      dismiss();
    }}
    onpointerdown={(e) => {
      if (e.target === dialog) dismiss();
    }}
  >
    <div class="content">
      <div class="title">
        <ArrowUpCircle size={19} />版本更新<button
          class="icon"
          aria-label="关闭版本更新"
          onclick={dismiss}><X size={16} /></button
        >
      </div>
      <h2>MarkPulse <span>v{version}</span></h2>
      <p role="status">
        {checking
          ? "正在连接 GitHub…"
          : error
            ? error
            : latest
              ? "发现新版本 v" + latest
              : done
                ? "已是最新正式版"
                : settings.checked
                  ? "上次检查于 " + new Date(settings.checked * 1000).toLocaleString()
                  : "尚未检查"}
      </p>
      <label
        ><input
          type="checkbox"
          checked={settings.automatic}
          onchange={(e) => configure({ automatic: e.currentTarget.checked })}
        />自动检查更新</label
      >
      <p>每天向 GitHub 查询一次最新正式版。仅提醒，不会自动安装。</p>
      {#if settings.skipped}<button onclick={() => configure({ skip: "" })}
          >恢复 v{settings.skipped} 的提醒</button
        >{/if}
      {#if latest}{@render actions()}{:else}
        <div class="controls">
          <button onclick={release}>发行说明<ExternalLink size={13} /></button><button
            class="primary"
            disabled={checking}
            onclick={() => check(true)}>检查更新</button
          >
        </div>
      {/if}
    </div>
  </dialog>
{:else if latest && !blocked}
  <div class="reminder" role="status">
    <div class="title">
      <ArrowUpCircle size={19} />发现 MarkPulse v{latest}<button
        class="icon"
        aria-label="稍后提醒"
        onclick={dismiss}><X size={15} /></button
      >
    </div>
    <p>{error || "当前为 v" + version + "，可查看发行说明并下载安装包。"}</p>
    {@render actions()}
  </div>
{/if}

<style>
  dialog,
  .reminder {
    padding: 0;
    background: var(--paper);
    border: 1px solid var(--edge);
    color: var(--ink);
    border-radius: 16px;
    box-shadow:
      0 12px 55px #09152c26,
      0 2px 5px #0c1c2d18;
    font-size: 13px;
    outline: none;
  }
  dialog {
    width: min(414px, 92vw);
  }
  dialog::backdrop {
    background: #10192640;
  }
  .content,
  .reminder {
    padding: 18px 21px;
  }
  .reminder {
    position: fixed;
    right: 18px;
    bottom: 18px;
    z-index: 11;
    width: min(380px, 90vw);
  }
  .title,
  .controls,
  label {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .title {
    font-size: 15px;
    font-weight: 600;
  }
  .title :global(svg:first-child),
  h2 span {
    color: var(--accent);
  }
  .title .icon {
    margin-left: auto;
  }
  h2 {
    font-size: 21px;
    margin: 20px 0 4px;
  }
  p {
    color: var(--muted);
    margin: 7px 0 12px;
    line-height: 1.6;
  }
  label {
    margin-top: 20px;
  }
  input {
    accent-color: var(--accent);
    margin: 0;
  }
  .controls {
    justify-content: flex-end;
    margin-top: 17px;
    gap: 3px;
  }
  button:not(.icon) {
    padding: 7px 10px;
    gap: 6px;
    border-radius: 7px;
  }
  .primary {
    background: var(--accent);
    color: var(--paper);
    margin-left: 4px;
  }
</style>
