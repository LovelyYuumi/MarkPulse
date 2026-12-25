<script lang="ts">
  import { tick } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import { invoke } from "@tauri-apps/api/core";
  import { message } from "@tauri-apps/plugin-dialog";
  import {
    FolderOpen,
    Folder,
    FolderClosed,
    FileText,
    ChevronRight,
    ChevronDown,
    FilePlus2,
    FolderPlus,
    RefreshCw,
    X,
    Search,
    CaseSensitive,
    WholeWord,
    Trash2,
    PencilLine,
    FolderSearch,
    ListTree,
    GitBranch,
  } from "lucide-svelte";
  import type {
    FolderSnapshot,
    SearchFileHit,
    SidebarTab,
    TocEntry,
    TreeEntry,
  } from "../documents/folder";
  import type { DocumentStats } from "../documents/stats";
  import { mac } from "../bridge/native";

  let {
    activeTab,
    onTabChange,
    workspace,
    activePath,
    hasSavedDoc,
    onPickFolder,
    onOpenCurrentDir,
    onCloseFolder,
    onRefreshFolder,
    onOpenFile,
    onOpenSearchHit,
    onClose,
    report,
    isMarkdown = false,
    toc = [],
    charts = [],
    activeHeading = 0,
    stats,
    onJumpLine,
    onOutlineScrollPause,
    refreshToken = 0,
  }: {
    activeTab: SidebarTab;
    onTabChange: (tab: SidebarTab) => void;
    workspace: FolderSnapshot | null;
    activePath: string | null;
    hasSavedDoc: boolean;
    onPickFolder: () => void;
    onOpenCurrentDir: () => void;
    onCloseFolder: () => void;
    onRefreshFolder: () => void;
    onOpenFile: (path: string) => void;
    onOpenSearchHit: (path: string, line: number, query: string) => void;
    onClose: () => void;
    report: (error: unknown) => void;
    isMarkdown?: boolean;
    toc?: TocEntry[];
    charts?: TocEntry[];
    activeHeading?: number;
    stats?: DocumentStats;
    onJumpLine?: (line: number) => void;
    onOutlineScrollPause?: () => void;
    refreshToken?: number;
  } = $props();

  let width = $state(268);
  const expanded = new SvelteSet<string>();
  const children = new SvelteMap<string, TreeEntry[]>();
  let creating = $state<{ dir: string; isDir: boolean; value: string } | null>(null);
  let renaming = $state<{ entry: TreeEntry; value: string } | null>(null);
  let outlineFilter = $state("");
  let createInput = $state<HTMLInputElement>();
  let renameInput = $state<HTMLInputElement>();
  let searchInput = $state<HTMLInputElement>();
  let searchQuery = $state("");
  let searchSensitive = $state(false);
  let searchWholeWord = $state(false);
  let searching = $state(false);
  let searchResults = $state.raw<SearchFileHit[]>([]);
  let searchDone = $state(false);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchSeq = 0;

  let lastRoot = "";
  $effect(() => {
    const root = workspace?.root ?? "";
    if (root !== lastRoot) {
      lastRoot = root;
      expanded.clear();
      children.clear();
      creating = null;
      renaming = null;
      searchResults = [];
      searchDone = false;
    }
  });

  $effect(() => {
    const token = refreshToken;
    if (!token || !workspace) return;
    for (const dir of [...expanded]) {
      invoke<TreeEntry[]>("folder_children", { dir })
        .then((list) => children.set(dir, list))
        .catch(() => {
          expanded.delete(dir);
          children.delete(dir);
        });
    }
  });

  $effect(() => {
    if (activeTab === "search" && workspace) {
      tick().then(() => searchInput?.focus());
    }
  });

  async function toggleDir(path: string) {
    if (expanded.has(path)) {
      expanded.delete(path);
      return;
    }
    try {
      const list = await invoke<TreeEntry[]>("folder_children", { dir: path });
      children.set(path, list);
      expanded.add(path);
    } catch (e) {
      report(e);
    }
  }

  async function reloadDir(dir: string) {
    if (!workspace) return;
    if (dir === workspace.root) {
      onRefreshFolder();
      return;
    }
    try {
      const list = await invoke<TreeEntry[]>("folder_children", { dir });
      children.set(dir, list);
    } catch (e) {
      report(e);
    }
  }

  function startCreate(dir: string, isDir: boolean) {
    if (!workspace) return;
    creating = { dir, isDir, value: isDir ? "" : "untitled.md" };
    renaming = null;
    if (dir !== workspace.root && !expanded.has(dir)) {
      void toggleDir(dir);
    }
    tick().then(() => {
      createInput?.focus();
      createInput?.select();
    });
  }

  async function submitCreate() {
    if (!creating) return;
    const { dir, isDir, value } = creating;
    const trimmed = value.trim();
    if (!trimmed) {
      creating = null;
      return;
    }
    try {
      const created = await invoke<string>("folder_create", { dir, name: trimmed, isDir });
      creating = null;
      await reloadDir(dir);
      onRefreshFolder();
      if (!isDir) onOpenFile(created);
    } catch (e) {
      report(e);
    }
  }

  function startRename(entry: TreeEntry) {
    renaming = { entry, value: entry.name };
    creating = null;
    tick().then(() => {
      renameInput?.focus();
      const dot = entry.is_dir ? -1 : entry.name.lastIndexOf(".");
      renameInput?.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
    });
  }

  async function submitRename() {
    if (!renaming) return;
    const { entry, value } = renaming;
    const trimmed = value.trim();
    if (!trimmed || trimmed === entry.name) {
      renaming = null;
      return;
    }
    try {
      await invoke("folder_rename", { path: entry.path, name: trimmed });
      renaming = null;
      const parent = entry.path.replace(/[\\/][^\\/]+$/, "");
      if (workspace && parent && parent !== workspace.root) await reloadDir(parent);
      onRefreshFolder();
    } catch (e) {
      report(e);
    }
  }

  async function trashEntry(entry: TreeEntry) {
    const confirmed = await message(`确定将「${entry.name}」移至${mac ? "废纸篓" : "回收站"}？`, {
      title: entry.name,
      kind: "warning",
      buttons: "OkCancel",
    });
    if (confirmed !== "Ok") return;
    try {
      await invoke("folder_trash", { path: entry.path });
      if (entry.is_dir) {
        expanded.delete(entry.path);
        children.delete(entry.path);
      }
      const parent = entry.path.replace(/[\\/][^\\/]+$/, "");
      if (workspace && parent && parent !== workspace.root) await reloadDir(parent);
      onRefreshFolder();
    } catch (e) {
      report(e);
    }
  }

  function reveal(path: string) {
    invoke("reveal_path", { path }).catch(report);
  }

  function scheduleSearch(immediate = false) {
    clearTimeout(searchTimer);
    if (!workspace || !searchQuery) {
      searchResults = [];
      searchDone = false;
      searching = false;
      return;
    }
    const seq = ++searchSeq;
    const run = async () => {
      searching = true;
      try {
        const res = await invoke<SearchFileHit[]>("search_workspace", {
          query: searchQuery,
          sensitive: searchSensitive,
          wholeWord: searchWholeWord,
        });
        if (seq !== searchSeq) return;
        searchResults = res;
        searchDone = true;
      } catch (e) {
        if (seq === searchSeq) report(e);
      } finally {
        if (seq === searchSeq) searching = false;
      }
    };
    if (immediate) void run();
    else searchTimer = setTimeout(run, 220);
  }

  function resize(e: PointerEvent) {
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = width;
    handle.onpointermove = (event) => {
      width = Math.max(220, Math.min(440, startW + event.clientX - startX));
    };
    handle.onlostpointercapture = () => (handle.onpointermove = null);
  }

  const rawToc = $derived(activeTab === "charts" ? charts : toc);
  const filteredToc = $derived.by(() => {
    const term = outlineFilter.trim().toLowerCase();
    if (!term) return rawToc;
    return rawToc.filter((entry) => entry.title.toLowerCase().includes(term));
  });
  const totalHits = $derived(searchResults.reduce((acc, file) => acc + file.matches.length, 0));
</script>

{#snippet treeRows(entries: TreeEntry[], depth: number)}
  {#each entries as entry (entry.path)}
    {@const isOpen = expanded.has(entry.path)}
    {@const isActive = activePath === entry.path}
    {#if renaming?.entry.path === entry.path}
      <form
        class="inline-form"
        style:padding-left={10 + depth * 14 + "px"}
        onsubmit={(e) => {
          e.preventDefault();
          void submitRename();
        }}
      >
        <input
          bind:this={renameInput}
          bind:value={renaming.value}
          aria-label="重命名"
          onkeydown={(e) => {
            if (e.key === "Escape") renaming = null;
          }}
          onblur={() => void submitRename()}
        />
      </form>
    {:else}
      <div class="tree-row" class:active={isActive} style:padding-left={8 + depth * 14 + "px"}>
        <button
          class="tree-main"
          disabled={!entry.is_dir && !entry.supported}
          aria-current={isActive ? "page" : undefined}
          data-tip={entry.path}
          onclick={() => (entry.is_dir ? void toggleDir(entry.path) : onOpenFile(entry.path))}
        >
          {#if entry.is_dir}
            <span class="caret">
              {#if isOpen}<ChevronDown size={13} />{:else}<ChevronRight size={13} />{/if}
            </span>
            {#if isOpen}<FolderOpen size={14} />{:else}<FolderClosed size={14} />{/if}
          {:else}
            <span class="caret"></span>
            <FileText size={14} />
          {/if}
          <span class="name">{entry.name}</span>
        </button>
        <span class="row-actions">
          {#if entry.is_dir}
            <button
              class="mini"
              aria-label="在此新建文件"
              data-tip="新建文件"
              onclick={() => startCreate(entry.path, false)}><FilePlus2 size={12} /></button
            >
          {/if}
          <button
            class="mini"
            aria-label={"重命名 " + entry.name}
            data-tip="重命名"
            onclick={() => startRename(entry)}><PencilLine size={12} /></button
          >
          <button
            class="mini"
            aria-label={"在文件管理器中显示 " + entry.name}
            data-tip={mac ? "在 Finder 中显示" : "在资源管理器中显示"}
            onclick={() => reveal(entry.path)}><FolderSearch size={12} /></button
          >
          <button
            class="mini danger"
            aria-label={"删除 " + entry.name}
            data-tip={mac ? "移至废纸篓" : "移至回收站"}
            onclick={() => void trashEntry(entry)}><Trash2 size={12} /></button
          >
        </span>
      </div>
    {/if}
    {#if creating?.dir === entry.path && entry.is_dir}
      <form
        class="inline-form"
        style:padding-left={24 + depth * 14 + "px"}
        onsubmit={(e) => {
          e.preventDefault();
          void submitCreate();
        }}
      >
        <input
          bind:this={createInput}
          bind:value={creating.value}
          placeholder={creating.isDir ? "文件夹名称" : "文件名（如 note.md）"}
          aria-label={creating.isDir ? "新建文件夹名称" : "新建文件名称"}
          onkeydown={(e) => {
            if (e.key === "Escape") creating = null;
          }}
        />
      </form>
    {/if}
    {#if entry.is_dir && isOpen}
      {@render treeRows(children.get(entry.path) ?? [], depth + 1)}
    {/if}
  {/each}
{/snippet}

<aside class="sidebar" style:width={width + "px"} aria-label="左侧边栏">
  <div class="sidebar-tabs" role="tablist">
    <button
      role="tab"
      aria-selected={activeTab === "files"}
      class:on={activeTab === "files"}
      data-tip="工作区文件"
      onclick={() => onTabChange("files")}><Folder size={14} /><span>文件</span></button
    >
    <button
      role="tab"
      aria-selected={activeTab === "outline"}
      class:on={activeTab === "outline"}
      data-tip="文档大纲"
      onclick={() => onTabChange("outline")}><ListTree size={14} /><span>大纲</span></button
    >
    <button
      role="tab"
      aria-selected={activeTab === "charts"}
      class:on={activeTab === "charts"}
      data-tip="图表目录"
      onclick={() => onTabChange("charts")}><GitBranch size={14} /><span>图表</span></button
    >
    <button
      role="tab"
      aria-selected={activeTab === "search"}
      class:on={activeTab === "search"}
      data-tip="在文件夹中搜索"
      onclick={() => onTabChange("search")}><Search size={14} /><span>搜索</span></button
    >
    <button
      class="icon close-side"
      aria-label={activeTab === "outline" || activeTab === "charts" ? "关闭大纲" : "关闭侧栏"}
      onclick={onClose}><X size={14} /></button
    >
  </div>

  {#if activeTab === "files"}
    {#if !workspace}
      <div class="sidebar-empty">
        <FolderOpen size={26} />
        <p>打开文件夹即可浏览目录树并按需全文搜索，无需建库。</p>
        <button class="primary" onclick={onPickFolder}>打开文件夹…</button>
        {#if hasSavedDoc}
          <button class="secondary" onclick={onOpenCurrentDir}>打开当前文件目录</button>
        {/if}
      </div>
    {:else}
      <div class="folder-head">
        <strong data-tip={workspace.root}>{workspace.name}</strong>
        <button
          class="mini"
          aria-label="新建文件"
          data-tip="新建文件"
          onclick={() => startCreate(workspace.root, false)}><FilePlus2 size={14} /></button
        >
        <button
          class="mini"
          aria-label="新建文件夹"
          data-tip="新建文件夹"
          onclick={() => startCreate(workspace.root, true)}><FolderPlus size={14} /></button
        >
        <button class="mini" aria-label="刷新目录" data-tip="刷新目录" onclick={onRefreshFolder}
          ><RefreshCw size={13} /></button
        >
        <button class="mini" aria-label="关闭工作区" data-tip="关闭工作区" onclick={onCloseFolder}
          ><X size={14} /></button
        >
      </div>
      <div class="sidebar-body">
        {#if creating?.dir === workspace.root}
          <form
            class="inline-form"
            onsubmit={(e) => {
              e.preventDefault();
              void submitCreate();
            }}
          >
            <input
              bind:this={createInput}
              bind:value={creating.value}
              placeholder={creating.isDir ? "文件夹名称" : "文件名（如 note.md）"}
              aria-label={creating.isDir ? "新建文件夹名称" : "新建文件名称"}
              onkeydown={(e) => {
                if (e.key === "Escape") creating = null;
              }}
            />
          </form>
        {/if}
        {@render treeRows(workspace.entries, 0)}
      </div>
    {/if}
  {:else if activeTab === "outline" || activeTab === "charts"}
    {#if !isMarkdown}
      <div class="sidebar-empty">
        <p>仅 Markdown 文档提供大纲与图表目录。</p>
      </div>
    {:else}
      {#if rawToc.length > 4}
        <input
          class="sidebar-filter"
          type="search"
          bind:value={outlineFilter}
          placeholder={activeTab === "charts" ? "筛选图表…" : "筛选大纲…"}
          aria-label="筛选大纲"
        />
      {/if}
      <nav
        class="sidebar-body outline-list"
        aria-label="文档目录"
        onwheel={onOutlineScrollPause}
        onpointerdown={onOutlineScrollPause}
      >
        {#each filteredToc as entry (entry.line)}
          <button
            class="toc-item"
            aria-current={entry.line === activeHeading ? "location" : undefined}
            data-tip={entry.title}
            style:padding-left={12 + (entry.level - 1) * 11 + "px"}
            onclick={() => onJumpLine?.(entry.line)}>{entry.title}</button
          >
        {:else}
          <p class="hint">
            {outlineFilter.trim()
              ? "没有匹配项"
              : activeTab === "charts"
                ? "文档没有 Mermaid 图表"
                : "文档还没有标题"}
          </p>
        {/each}
      </nav>
      {#if stats}
        <div class="sidebar-stats" aria-label="文档统计">
          <span>{stats.words} 字</span>
          <span>{stats.lines} 行</span>
          <span>{stats.minutes ? `约 ${stats.minutes} 分钟` : "空文档"}</span>
        </div>
      {/if}
    {/if}
  {:else if !workspace}
    <div class="sidebar-empty">
      <Search size={24} />
      <p>先打开一个文件夹，即可多线程检索所有文档内容。</p>
      <button class="primary" onclick={onPickFolder}>打开文件夹…</button>
    </div>
  {:else}
    <div class="search-box">
      <input
        bind:this={searchInput}
        bind:value={searchQuery}
        placeholder="搜索文件内容…"
        aria-label="跨文件搜索"
        oninput={() => scheduleSearch(false)}
        onkeydown={(e) => {
          if (e.key === "Enter" && !e.isComposing) scheduleSearch(true);
        }}
      />
      <button
        class="mini"
        aria-label="区分大小写"
        aria-pressed={searchSensitive}
        data-tip="区分大小写"
        onclick={() => {
          searchSensitive = !searchSensitive;
          scheduleSearch(true);
        }}><CaseSensitive size={15} /></button
      >
      <button
        class="mini"
        aria-label="全词匹配"
        aria-pressed={searchWholeWord}
        data-tip="全词匹配"
        onclick={() => {
          searchWholeWord = !searchWholeWord;
          scheduleSearch(true);
        }}><WholeWord size={15} /></button
      >
    </div>
    <div class="search-status">
      {#if searching}搜索中…{:else if searchDone}{searchResults.length} 个文件，共 {totalHits} 处匹配{:else}按回车立即搜索{/if}
    </div>
    <div class="sidebar-body">
      {#each searchResults as file (file.path)}
        <div class="search-group">
          <button
            class="search-file"
            data-tip={file.relative}
            onclick={() => onOpenFile(file.path)}
          >
            <FileText size={13} />
            <span class="name">{file.relative}</span>
            <small>{file.matches.length}</small>
          </button>
          {#each file.matches as hit (hit.line + ":" + hit.column)}
            <button
              class="search-hit"
              onclick={() => onOpenSearchHit(file.path, hit.line, searchQuery)}
            >
              <span class="ln">{hit.line}</span>
              <span class="preview"
                >{hit.preview.slice(0, hit.match_start)}<mark
                  >{hit.preview.slice(hit.match_start, hit.match_end)}</mark
                >{hit.preview.slice(hit.match_end)}</span
              >
            </button>
          {/each}
        </div>
      {:else}
        {#if searchDone && !searching}<p class="hint">没有找到匹配内容</p>{/if}
      {/each}
    </div>
  {/if}

  <button
    class="sidebar-grip"
    aria-label="拖动调整侧栏宽度"
    onpointerdown={resize}
    ondblclick={() => (width = 268)}
  ></button>
</aside>

<style>
  .sidebar {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    max-width: 45vw;
    background: var(--soft);
    border-right: 1px solid var(--edge);
    color: var(--ink);
    font-size: 13px;
    overflow: hidden;
  }
  .sidebar-tabs {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px 6px 5px;
    border-bottom: 1px solid var(--edge);
  }
  .sidebar-tabs button[role="tab"] {
    flex: 1 1 0;
    min-width: 0;
    justify-content: center;
    padding: 4px 4px;
    border-radius: 6px;
    font-size: 12px;
    gap: 3px;
    color: var(--muted);
    white-space: nowrap;
  }
  .sidebar-tabs button[role="tab"].on {
    color: var(--accent);
    background: var(--paper);
    box-shadow: 0 1px 2px #0001;
    font-weight: 560;
  }
  .close-side {
    flex: none;
    margin-left: 2px;
    width: 24px;
    height: 24px;
  }
  .folder-head {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 7px 8px 5px 12px;
    border-bottom: 1px solid var(--edge);
  }
  .folder-head strong {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sidebar-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 6px 5px 16px;
  }
  .sidebar-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 20px;
    text-align: center;
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.55;
  }
  .sidebar-empty .primary,
  .sidebar-empty .secondary {
    padding: 6px 14px;
    border-radius: 8px;
    font-size: 12.5px;
  }
  .sidebar-empty .primary {
    background: var(--accent);
    color: var(--paper);
    font-weight: 550;
  }
  .sidebar-empty .secondary {
    border: 1px solid var(--edge);
    background: var(--paper);
    color: var(--ink);
  }
  .tree-row {
    display: flex;
    align-items: center;
    border-radius: 6px;
    padding-right: 4px;
  }
  .tree-row:hover {
    background: var(--hover);
  }
  .tree-row.active {
    background: var(--tint);
    color: var(--accent);
  }
  .tree-main {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;
    gap: 5px;
    padding: 5px 4px;
    font-size: 12.5px;
    text-align: left;
  }
  .tree-main:hover {
    background: transparent;
  }
  .tree-main .caret {
    display: inline-flex;
    width: 13px;
    flex: none;
    color: var(--muted);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row-actions {
    display: none;
    align-items: center;
    gap: 1px;
  }
  .tree-row:hover .row-actions,
  .tree-row:focus-within .row-actions {
    display: flex;
  }
  .mini {
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: var(--muted);
    flex: none;
  }
  .mini[aria-pressed="true"] {
    color: var(--accent);
    background: var(--tint);
  }
  .mini.danger:hover {
    color: var(--danger);
  }
  .inline-form {
    padding: 3px 8px;
  }
  .inline-form input,
  .sidebar-filter,
  .search-box input {
    width: 100%;
    padding: 5px 8px;
    border: 1px solid var(--edge);
    border-radius: 7px;
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    outline: none;
  }
  .inline-form input:focus-visible,
  .sidebar-filter:focus-visible,
  .search-box input:focus-visible {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--tint);
  }
  .sidebar-filter {
    margin: 8px 8px 2px;
    width: calc(100% - 16px);
  }
  .toc-item {
    display: block;
    width: 100%;
    text-align: left;
    padding: 7px 8px;
    border-radius: 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: 12.5px;
  }
  .toc-item[aria-current] {
    background: var(--tint);
    box-shadow: inset 3px 0 var(--accent);
    color: var(--accent);
    font-weight: 600;
  }
  .toc-item:hover {
    background: var(--tint);
    color: var(--accent);
  }
  .sidebar-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    padding: 8px 12px 10px;
    border-top: 1px solid var(--edge);
    font-size: 11.5px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .search-box {
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 8px 8px 4px;
  }
  .search-box input {
    flex: 1;
    min-width: 0;
  }
  .search-status {
    padding: 0 10px 6px;
    font-size: 11.5px;
    color: var(--muted);
    border-bottom: 1px solid var(--edge);
  }
  .search-group {
    margin-bottom: 8px;
  }
  .search-file {
    width: 100%;
    justify-content: flex-start;
    text-align: left;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 560;
  }
  .search-file small {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .search-hit {
    width: 100%;
    justify-content: flex-start;
    align-items: flex-start;
    gap: 6px;
    padding: 3px 8px 3px 16px;
    border-radius: 5px;
    text-align: left;
    font-size: 12px;
    line-height: 1.45;
  }
  .search-hit .ln {
    flex: none;
    min-width: 24px;
    text-align: right;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 11px;
  }
  .search-hit .preview {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink);
  }
  .search-hit mark {
    background: var(--find-bg);
    color: var(--find-text);
    border-radius: 2px;
    padding: 0 1px;
  }
  .hint {
    padding: 12px;
    color: var(--muted);
    font-size: 12.5px;
  }
  .sidebar-grip {
    position: absolute;
    top: 0;
    right: -3px;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
    touch-action: none;
    background: transparent;
  }
  .sidebar-grip:hover {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  @media (max-width: 720px) {
    .sidebar {
      position: absolute;
      z-index: 6;
      top: 0;
      bottom: 0;
      left: 0;
      box-shadow: 6px 0 18px #0002;
    }
  }
</style>
