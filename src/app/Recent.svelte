<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    Clock3,
    Search,
    Pin,
    X,
    FileSearch,
    ChevronRight,
    Settings2,
    Trash2,
    ArrowUp,
    ArrowDown,
    CornerDownLeft,
    FolderSearch,
    Pause,
    Play,
  } from "lucide-svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { mac } from "../bridge/native";
  import { ageGroup, recentRows, shortTime, type Recent, type Visit } from "../documents/recent";

  let {
    data,
    show,
    close,
    full = false,
  }: { data: Recent; show: () => void; close?: () => void; full?: boolean } = $props();
  let dialog = $state<HTMLDialogElement>();
  let input = $state<HTMLInputElement>();
  let query = $state(""),
    selected = $state(""),
    error = $state(""),
    busy = $state(false);
  let options = $state(false),
    confirming = $state(false),
    includePinned = $state(false);
  let missing = $state.raw(new Set<string>());
  let now = $state(Date.now());
  const rows = $derived(recentRows(data.items, query, !full));
  const index = $derived(
    Math.max(
      0,
      rows.findIndex((v) => v.path === selected),
    ),
  );
  // Filter locally. Typing in the search box must not rescan the disk.
  const paths = $derived(
    full ? data.items.map((row) => row.path) : data.enabled ? rows.map((row) => row.path) : [],
  );
  const hasPins = $derived(data.items.some((v) => v.pinned));
  const allPinned = $derived(hasPins && data.items.every((v) => v.pinned));
  async function change(action: string, args: Record<string, unknown> = {}) {
    error = "";
    try {
      await invoke("change_recents", { change: { action, ...args } });
      return true;
    } catch (e) {
      error = String(e);
      return false;
    }
  }
  async function open(entry: Visit) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      if (
        await invoke<boolean>("open_recent", { path: entry.path, locate: missing.has(entry.path) })
      )
        close?.();
    } catch (e) {
      error = String(e);
      if (error.includes("重新定位")) missing = new Set([...missing, entry.path]);
    } finally {
      busy = false;
    }
  }
  function focusInput() {
    tick().then(() => input?.focus());
  }
  function exit() {
    if (confirming) {
      confirming = false;
      focusInput();
    } else if (options) {
      options = false;
      focusInput();
    } else close?.();
  }
  function key(e: KeyboardEvent) {
    if (e.isComposing || !full) return;
    if (e.key === "Escape") {
      e.preventDefault();
      exit();
      return;
    }
    if (e.target !== input || confirming || !rows.length) return;
    if (e.key === "Enter") {
      e.preventDefault();
      open(rows[index]);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? rows.length - 1
          : (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    selected = rows[next].path;
    tick().then(() => dialog?.querySelector(".current")?.scrollIntoView({ block: "nearest" }));
  }
  onMount(() => {
    if (full) {
      dialog?.showModal();
      input?.focus();
    }
    const timer = setInterval(() => {
      if (!document.hidden) now = Date.now();
    }, 60000);
    return () => clearInterval(timer);
  });
  let refresh = $state(0);
  $effect(() => {
    const files = paths;
    if (!files.length) return;
    const delay = refresh ? 80 : 40;
    let disposed = false;
    const timer = setTimeout(() => {
      invoke<string[]>("missing_recents", { paths: files })
        .then((values) => {
          if (!disposed) missing = new Set(values);
        })
        .catch(() => {});
    }, delay);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  });
</script>

<svelte:window onfocus={() => refresh++} />
{#snippet list()}
  {#each rows as row, i (row.path)}
    {@const group = ageGroup(row, now)}
    {@const lost = missing.has(row.path)}
    {#if full && (i === 0 || ageGroup(rows[i - 1], now) !== group)}<h3>{group}</h3>{/if}
    <div
      role="group"
      class="record"
      class:current={full && i === index}
      class:missing={lost}
      onpointermove={() => {
        if (full) selected = row.path;
      }}
    >
      <button
        class="open-row"
        data-tip={row.path}
        data-hint={lost
          ? "文件不可用，点击重新定位"
          : row.accessed
            ? new Date(row.accessed * 1000).toLocaleString()
            : undefined}
        onclick={() => open(row)}
        aria-current={full && i === index ? "true" : undefined}
      >
        <span class="sheet" data-type={row.kind}>{row.tag}</span>
        <span class="identity">
          <strong>{row.name}</strong>
          <span dir="rtl"><bdi dir="ltr">{row.folder}</bdi></span>
        </span>
        {#if lost}
          <span class="lost"><FolderSearch size={14} />重新定位</span>
        {:else}
          {#if row.progress}<span class="progress"
              >{row.progress}
              {#if row.percent != null}<span class="track"
                  ><i style:width={row.percent + "%"}></i></span
                >{/if}
            </span>{/if}
          <time>{shortTime(row.accessed, now)}</time>
        {/if}
      </button>
      <button
        class="icon pin"
        class:fixed={row.pinned}
        aria-label={(row.pinned ? "取消固定 " : "固定 ") + row.name}
        data-tip={row.pinned ? "取消固定" : "固定到最近阅读顶部"}
        onclick={() => change("pin", { path: row.path, value: !row.pinned })}
      >
        {#if row.pinned}<Pin size={15} fill="currentColor" />{:else}<Pin size={15} />{/if}
      </button>
      <button
        class="icon remove"
        aria-label={"移除记录 " + row.name}
        data-tip="移除这条记录"
        data-hint="保留原文件"
        onclick={() => change("remove", { path: row.path })}><X size={15} /></button
      >
    </div>
  {:else}
    {#if full}<div class="blank">
        <FileSearch size={28} /><strong
          >{query ? "没有匹配的文件" : data.enabled ? "还没有阅读记录" : "已暂停记录"}</strong
        ><span
          >{query
            ? "试试目录名或文件类型"
            : data.enabled
              ? "打开文件后，可在这里继续阅读。"
              : "恢复记录后，新打开的文件会出现在这里。"}</span
        >
      </div>{/if}
  {/each}
{/snippet}
{#if full}
  <dialog
    aria-label="最近阅读"
    bind:this={dialog}
    onkeydown={key}
    oncancel={(e) => {
      e.preventDefault();
      exit();
    }}
    onpointerdown={(e) => {
      if (e.target === dialog) exit();
    }}
  >
    <div class="panel">
      <div class="heading">
        <Clock3 size={18} />
        <h2>最近阅读</h2>
        <small>{data.items.length}</small>
        <button
          class="recording"
          data-tip={data.enabled ? "暂停记录" : "恢复记录"}
          data-hint="保留已有记录"
          onclick={() => change("enabled", { value: !data.enabled })}
        >
          {#if data.enabled}<Pause size={13} />暂停记录{:else}<Play size={13} />恢复记录{/if}
        </button>
        <button
          class="icon"
          aria-label="历史记录设置"
          aria-pressed={options}
          onclick={() => {
            options = !options;
            confirming = false;
          }}><Settings2 size={17} /></button
        >
        <button class="icon" aria-label="关闭最近阅读" data-keys="Esc" onclick={close}
          ><X size={17} /></button
        >
      </div>
      {#if options}
        <div class="prefs">
          <label
            >自动清理
            <select
              aria-label="自动清理"
              value={data.days}
              onchange={(e) => change("retention", { days: Number(e.currentTarget.value) })}
            >
              <option value={0}>仅按数量</option>{#each [7, 30, 90] as days (days)}<option
                  value={days}>{days} 天前</option
                >{/each}
            </select>
          </label>
          <label
            ><input
              type="checkbox"
              checked={data.system}
              onchange={(e) => change("system", { value: e.currentTarget.checked })}
            />在 {mac ? "Dock" : "任务栏"} 中显示最近文件</label
          >
          <p>
            保留最近 100
            份文件，固定项不限量。更改期限将立即移除过期的未固定记录。暂停时停止记录并隐藏系统入口。
          </p>
        </div>
      {/if}
      <div class="search-field">
        <Search size={17} /><input
          type="text"
          bind:this={input}
          bind:value={query}
          aria-label="搜索最近阅读"
          placeholder="搜索文件名、路径或类型"
          oninput={() => (selected = "")}
        />
        {#if query}<button
            class="icon"
            aria-label="清除搜索"
            onclick={() => {
              query = "";
              selected = "";
              focusInput();
            }}><X size={14} /></button
          >{/if}
      </div>
      {#if !data.enabled}<p class="paused">记录已暂停，阅读进度不会更新。</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="results" inert={confirming}>{@render list()}</div>
      {#if confirming}
        <div class="confirm">
          <div>清除阅读记录？原文件将保留。</div>
          {#if hasPins}<label
              ><input type="checkbox" bind:checked={includePinned} />包括固定项</label
            >{/if}
          <button onclick={exit}>取消</button>
          <button
            class="danger"
            disabled={allPinned && !includePinned}
            onclick={async () => {
              if (await change("clear", { include_pinned: includePinned })) {
                confirming = false;
                query = "";
                focusInput();
              }
            }}>确认清除</button
          >
        </div>
      {:else}
        <div class="foot">
          <ArrowUp size={13} /><ArrowDown size={13} />选择 <CornerDownLeft size={13} />打开
          <button
            disabled={!data.items.length}
            onclick={() => {
              includePinned = false;
              confirming = true;
            }}><Trash2 size={13} />清空记录</button
          >
        </div>
      {/if}
    </div>
  </dialog>
{:else if data.enabled && data.items.length}
  <section aria-label="最近阅读">
    <div class="summary">
      <Clock3 size={15} />最近阅读<button
        onclick={show}
        data-command="recent"
        data-tip="搜索和管理阅读记录">查看全部<ChevronRight size={13} /></button
      >
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {@render list()}
  </section>
{:else}
  <button class="shortcut" onclick={show} data-command="recent" data-tip="最近阅读"
    ><Clock3 size={14} />{data.enabled ? "最近阅读" : "阅读记录已暂停"}<kbd
      >{mac ? "⌘⇧H" : "Ctrl+Shift+H"}</kbd
    ></button
  >
{/if}

<style>
  section,
  dialog {
    font-size: 13px;
    text-align: left;
    font-variant-numeric: tabular-nums;
  }
  section {
    width: min(552px, 80vw);
    margin: 26px auto 0;
  }
  dialog {
    border: 1px solid var(--edge);
    padding: 0;
    width: min(650px, 94vw);
    color: var(--ink);
    background: var(--paper);
    box-shadow:
      0 20px 72px #07132540,
      0 1px 8px #1015251f;
    border-radius: 18px;
    overflow: hidden;
  }
  dialog::backdrop {
    background: #10192640;
  }
  .panel {
    display: flex;
    flex-direction: column;
    max-height: 90vh;
  }
  .summary,
  .summary button,
  .shortcut,
  .heading,
  .record,
  .search-field,
  .foot,
  .confirm,
  .prefs,
  .prefs label,
  .confirm label,
  .lost {
    display: flex;
    align-items: center;
  }
  .heading,
  .summary {
    gap: 8px;
  }
  .summary {
    color: var(--muted);
    padding: 0 8px 7px;
    border-bottom: 1px solid var(--edge);
    margin-bottom: 5px;
    font-weight: 550;
  }
  .summary button,
  .shortcut {
    font-size: 12px;
    border-radius: 7px;
    padding: 5px 7px;
    gap: 4px;
  }
  .summary button {
    margin-left: auto;
    color: var(--accent);
  }
  .shortcut {
    margin: 20px auto 0;
    gap: 9px;
    color: var(--muted);
  }
  .heading {
    margin: 14px 17px 12px 22px;
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 650;
  }
  small {
    font-size: 12px;
    color: var(--muted);
  }
  .recording,
  .foot button,
  .confirm button {
    font-size: 12px;
    color: var(--muted);
    margin-left: auto;
    gap: 5px;
    padding: 6px 9px;
    border-radius: 7px;
  }
  .prefs {
    flex-wrap: wrap;
    gap: 8px 22px;
    padding: 10px 14px;
    border-radius: 10px;
    background: var(--soft);
    margin: 0 18px 12px;
  }
  .prefs p,
  .paused,
  .error {
    font-size: 12px;
    color: var(--muted);
    line-height: 1.55;
  }
  .paused,
  .error {
    margin: 5px 20px;
  }
  .error,
  .confirm .danger,
  .lost {
    color: var(--danger);
  }
  label {
    gap: 5px;
    accent-color: var(--accent);
  }
  select {
    font: inherit;
    border-radius: 5px;
    border: 1px solid var(--edge);
    color: var(--ink);
    background: var(--paper);
    padding: 4px;
  }
  .search-field {
    color: var(--muted);
    background: var(--soft);
    border: 1px solid var(--edge);
    padding: 0 10px;
    gap: 8px;
    margin: 0 18px 6px;
    border-radius: 10px;
  }
  .search-field:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--tint);
  }
  .search-field input {
    font: inherit;
    font-size: 14px;
    border: 0;
    outline: 0;
    color: var(--ink);
    background: none;
    padding: 10px 0;
    flex: 1;
    min-width: 0;
  }
  .results {
    height: min(420px, 55vh);
    min-height: 80px;
    overflow: auto;
    padding: 0 10px 8px;
    scrollbar-width: thin;
    overscroll-behavior: contain;
  }
  h3 {
    margin: 13px 13px 4px;
    color: var(--muted);
    font-weight: 580;
    font-size: 12px;
  }
  .record {
    gap: 2px;
    border-radius: 10px;
    padding: 0 6px 0 10px;
    scroll-margin: 16px;
  }
  .record:hover,
  .record.current {
    background: var(--tint);
  }
  .open-row {
    flex: 1;
    justify-content: flex-start;
    gap: 13px;
    min-width: 0;
    padding: 8px 3px 8px 0;
    text-align: left;
  }
  .open-row:hover {
    background: none;
  }
  .identity {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: 3px;
  }
  .identity strong,
  .identity span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .identity strong {
    font-size: 14px;
    font-weight: 550;
  }
  .identity span {
    font-size: 11.5px;
    color: var(--muted);
    text-align: left;
  }
  .sheet {
    flex: none;
    position: relative;
    display: grid;
    place-items: center;
    align-items: end;
    width: 30px;
    height: 35px;
    padding-bottom: 6px;
    color: var(--accent);
    font-size: 9.5px;
    font-weight: 750;
    background: color-mix(in srgb, currentColor 8%, var(--paper));
    border: 1px solid color-mix(in srgb, currentColor 26%, transparent);
    border-radius: 5px;
    clip-path: polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 0 100%);
  }
  .sheet[data-type="json"],
  .sheet[data-type="code"] {
    font-size: 8.5px;
  }
  .sheet:before {
    content: "";
    position: absolute;
    top: -1px;
    right: -1px;
    width: 10px;
    height: 10px;
    background: currentColor;
    opacity: 0.35;
    border-bottom-left-radius: 3px;
  }
  .sheet[data-type="pdf"] {
    color: var(--code);
  }
  .sheet[data-type="csv"],
  .sheet[data-type="json"] {
    color: var(--string);
  }
  .sheet[data-type="code"] {
    color: var(--keyword);
  }
  .sheet[data-type="text"] {
    color: var(--muted);
  }
  .progress,
  time,
  .lost {
    font-size: 12px;
    text-align: right;
    white-space: nowrap;
  }
  time {
    color: var(--muted);
    width: 72px;
  }
  .progress {
    color: var(--accent);
  }
  .track {
    display: block;
    height: 3px;
    width: 54px;
    margin-top: 4px;
    background: var(--edge);
    overflow: hidden;
    border-radius: 4px;
  }
  .track i {
    display: block;
    background: currentColor;
    height: 100%;
  }
  .lost {
    gap: 5px;
  }
  .missing .identity,
  .missing .sheet {
    opacity: 0.62;
  }
  .record .icon {
    opacity: 0;
    width: 26px;
    height: 27px;
    border-radius: 6px;
  }
  .record .fixed,
  .record:hover .icon,
  .record:focus-within .icon,
  .record.current .icon {
    opacity: 1;
  }
  .fixed {
    color: var(--accent);
  }
  .foot,
  .confirm {
    padding: 9px 15px 9px 22px;
    color: var(--muted);
    border-top: 1px solid var(--edge);
    gap: 5px;
    font-size: 12px;
    flex-wrap: wrap;
  }
  .foot :global(svg:nth-child(3)) {
    margin-left: 10px;
  }
  .confirm button {
    margin: 0;
  }
  .confirm div {
    margin-right: auto;
  }
  .blank {
    display: flex;
    height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 9px;
    color: var(--muted);
  }
  .blank strong {
    font-size: 15px;
    color: var(--ink);
  }
  @media (max-width: 570px) {
    .open-row {
      gap: 7px;
    }
    .record {
      padding: 0 2px;
    }
    .progress,
    time {
      font-size: 11px;
    }
    time {
      width: 58px;
    }
    .track {
      width: 36px;
    }
    .identity strong {
      font-size: 13px;
    }
  }
  @media (max-height: 460px) {
    dialog {
      overflow: auto;
    }
    .panel {
      max-height: none;
    }
    .results {
      height: 38vh;
    }
    .heading {
      margin: 7px 12px;
    }
    .foot,
    .confirm {
      padding: 4px 12px;
    }
  }
</style>
