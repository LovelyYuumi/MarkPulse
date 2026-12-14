<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { ArrowUpCircle, ExternalLink, ShieldCheck, Download, X } from "lucide-svelte";
  import { version } from "../../package.json";
  import { detail, idle, percent, type Progress } from "./update";
  let {
    manual,
    checkNow,
    close,
    blocked,
    remember,
  }: {
    manual: boolean;
    checkNow: boolean;
    close: () => void;
    blocked: boolean;
    remember: boolean;
  } = $props();
  interface Settings {
    automatic: boolean;
    background: boolean;
    checked: number;
    skipped: string;
  }
  let settings = $state<Settings>({ automatic: true, background: true, checked: 0, skipped: "" });
  let progress = $state.raw<Progress>(idle);
  let error = $state(""),
    checking = $state(false),
    done = $state(false),
    reminder = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let started = false;
  let notifyWhenReady = false;
  const locked = $derived(["preparing", "installing"].includes(progress.phase));
  const ready = $derived(progress.phase === "ready");
  const loading = $derived(progress.phase === "downloading");
  const latest = $derived(progress.version);
  const status = $derived(
    error ||
      progress.error ||
      (checking
        ? "正在连接 GitHub…"
        : latest
          ? detail(progress)
          : done
            ? "已是最新正式版"
            : settings.checked
              ? "上次检查于 " + new Date(settings.checked * 1000).toLocaleString()
              : "尚未检查"),
  );
  function apply(next: Settings) {
    if (!next) return;
    settings = next;
    if (!next.automatic || next.skipped === latest) reminder = false;
  }
  async function configure(patch: { automatic?: boolean; background?: boolean; skip?: string }) {
    error = "";
    try {
      apply(await invoke<Settings>("update_settings", patch));
      if (patch.skip) dismiss();
    } catch (e) {
      error = String(e);
    }
  }
  function update(next: Progress) {
    if (!next || next.revision < progress.revision) return;
    if (notifyWhenReady && (next.phase === "ready" || next.phase === "failed")) {
      notifyWhenReady = false;
      reminder = !manual;
    }
    if (next.phase === "idle" || next.phase === "available") notifyWhenReady = false;
    progress = next;
    if (!next.version) reminder = false;
  }
  async function action(name: string) {
    error = "";
    try {
      if (name === "now") await invoke("install_update", { mode: "now" });
      else {
        update(await invoke<Progress>("update_action", { action: name }));
        if (name === "schedule" && !manual) dismiss();
      }
    } catch (e) {
      error = String(e);
    }
  }
  async function check(explicit: boolean) {
    if (
      checking ||
      loading ||
      locked ||
      ready ||
      (!explicit &&
        (!settings.automatic || document.hidden || !document.hasFocus() || manual || reminder))
    )
      return;
    checking = true;
    error = "";
    done = false;
    try {
      const result = await invoke<string | null>("check_updates", { manual: explicit });
      update(await invoke<Progress>("update_action", { action: "status" }));
      reminder = !!result && !manual && settings.automatic && settings.skipped !== result;
      done = explicit && manual;
    } catch (e) {
      if (explicit || manual) error = String(e);
    } finally {
      checking = false;
    }
  }
  function dismiss() {
    if (locked) return;
    notifyWhenReady = loading;
    reminder = false;
    error = "";
    done = false;
    if (manual) close();
  }
  function release() {
    const target = latest ? "tag/v" + latest : "latest";
    openUrl("https://github.com/LovelyYuumi/MarkPulse/releases/" + target).catch(
      () => (error = "无法打开浏览器，请前往 GitHub 发布页。"),
    );
  }
  $effect(() => {
    if (manual && dialog && !dialog.open) {
      dialog.showModal();
      dialog.focus();
      if (checkNow) untrack(() => check(true));
    }
  });
  onMount(() => {
    const listeners = [
      listen<Settings>("update-settings", (e) => apply(e.payload)),
      listen<Progress>("update-progress", (e) => update(e.payload)),
    ];
    Promise.all(listeners)
      .then(async () => {
        apply(await invoke<Settings>("update_settings"));
        update(await invoke<Progress>("update_action", { action: "status" }));
      })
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
      listeners.forEach((off) => off.then((fn) => fn()));
    };
  });
</script>

{#snippet summary()}
  <div class="version">
    {#if ready}<ShieldCheck size={22} />{:else}<ArrowUpCircle size={22} />{/if}
    <div>
      <strong>{latest ? "MarkPulse v" + latest : "MarkPulse"}</strong><small
        >当前版本 v{version}</small
      >
    </div>
  </div>
  <p role="status" class:problem={!!(error || progress.error)}>{status}</p>
  {#if loading}<progress aria-label="更新下载进度" max="100" value={percent(progress)}
    ></progress>{/if}
  {#if ready}<p>
      {remember
        ? "更新前会检查所有窗口，重启后恢复文件标签与阅读位置。"
        : "最近阅读已暂停，更新时不会保存文件路径或恢复标签页。"}
    </p>{/if}
  {#if latest && !locked}
    <div class="controls">
      {#if loading}
        <button onclick={() => action("cancel")}>取消下载</button>
        <button class="primary" onclick={dismiss}>后台继续</button>
      {:else if ready}
        <button onclick={() => action(progress.onExit ? "unschedule" : "schedule")}
          >{progress.onExit ? "取消退出时安装" : "退出时安装"}</button
        >
        <button class="primary" onclick={() => action("now")}>立即重启更新</button>
      {:else}
        <button onclick={dismiss}>稍后提醒</button>
        <button class="primary" onclick={() => action("download")}
          ><Download size={14} />{progress.phase === "failed" ? "重试下载" : "下载更新"}</button
        >
      {/if}
    </div>
  {/if}
  {#if !locked}
    <div class="links">
      <button onclick={release}
        >{progress.error ? "手动下载" : "发行说明"}<ExternalLink size={12} /></button
      >
      {#if latest && !loading}<button onclick={() => configure({ skip: latest })}>跳过此版本</button
        >{/if}
      {#if !latest}<button class="primary" disabled={checking} onclick={() => check(true)}
          >检查更新</button
        >{/if}
    </div>
  {/if}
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
        版本更新<button disabled={locked} class="icon" aria-label="关闭版本更新" onclick={dismiss}
          ><X size={16} /></button
        >
      </div>
      {@render summary()}
      <div class="preferences">
        <label
          ><input
            type="checkbox"
            disabled={locked}
            checked={settings.automatic}
            onchange={(e) => configure({ automatic: e.currentTarget.checked })}
          />每天自动检查正式版</label
        >
        <label
          ><input
            type="checkbox"
            disabled={locked}
            checked={settings.background}
            onchange={(e) => configure({ background: e.currentTarget.checked })}
          />发现新版后在后台下载</label
        >
        <p>下载后自动验证签名。由你选择安装时间，未保存的文档会暂停更新。</p>
        {#if settings.skipped}<button onclick={() => configure({ skip: "" })}
            >恢复 v{settings.skipped} 的提醒</button
          >{/if}
      </div>
    </div>
  </dialog>
{:else if reminder && latest && !blocked}
  <div class="reminder">
    <button class="icon dismiss" disabled={locked} aria-label="稍后提醒" onclick={dismiss}
      ><X size={15} /></button
    >
    {@render summary()}
  </div>
{/if}

<style>
  dialog,
  .reminder {
    padding: 0;
    background: var(--paper);
    color: var(--ink);
    border: 1px solid var(--edge);
    border-radius: 16px;
    box-shadow:
      0 12px 55px #09152c26,
      0 2px 5px #09152c18;
    font-size: 13px;
    outline: none;
  }
  dialog {
    width: min(410px, 92vw);
    max-height: 92vh;
    overflow: auto;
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
    width: min(365px, 90vw);
  }
  .title,
  .version,
  .controls,
  .links,
  label {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .title,
  .links {
    justify-content: space-between;
  }
  .title {
    font-size: 15px;
    font-weight: 600;
    margin-bottom: 18px;
  }
  .version {
    gap: 12px;
    color: var(--accent);
  }
  .version strong {
    font-size: 18px;
    color: var(--ink);
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 12px;
    margin-top: 3px;
  }
  p {
    margin: 10px 0;
    color: var(--muted);
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  .problem {
    color: var(--ink);
    font-weight: 500;
  }
  progress {
    display: block;
    width: 100%;
    height: 6px;
    accent-color: var(--accent);
    margin: 10px 0;
  }
  .dismiss {
    position: absolute;
    right: 14px;
    top: 14px;
  }
  .preferences {
    margin-top: 14px;
    padding-top: 5px;
    border-top: 1px solid var(--edge);
  }
  label {
    margin-top: 11px;
    cursor: pointer;
  }
  input {
    margin: 0;
    accent-color: var(--accent);
  }
  .controls {
    justify-content: flex-end;
    flex-wrap: wrap;
    margin-top: 15px;
  }
  button:not(.icon) {
    padding: 7px 10px;
    border-radius: 8px;
    font-size: 13px;
    gap: 5px;
  }
  .links {
    margin-top: 10px;
  }
  .links button:not(.primary) {
    color: var(--muted);
    padding-inline: 2px;
    font-size: 12px;
  }
  button.primary {
    background: var(--accent);
    color: var(--paper);
    font-weight: 550;
  }
</style>
