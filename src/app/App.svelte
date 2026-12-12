<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import {
    Plus,
    X,
    Minus,
    Square,
    FileText,
    FolderOpen,
    PenLine,
    Ellipsis,
    BookOpen,
    CodeXml,
    Columns2,
    ListTree,
    Palette,
    Sparkles,
  } from "lucide-svelte";
  import { mac, win, mod, subscribe, confirmClose, type Mail } from "../bridge/native";
  import { Tab } from "../documents/tab.svelte";
  import { listen } from "@tauri-apps/api/event";
  import { message } from "@tauri-apps/plugin-dialog";
  import Rename from "./Rename.svelte";
  import Document from "./Document.svelte";
  import Panel from "./Panel.svelte";
  import FindBar from "./FindBar.svelte";
  import { applyExternal, inspectDisk } from "../documents/external";
  import { locate, measure, sourceLine } from "../sync/scroll";
  import { commandList, human, resolveKey } from "../commands/registry";
  import {
    applyColors,
    chooseTheme,
    themeById,
    currentTheme,
    defaults,
    type Preferences,
  } from "../themes/catalog";
  import mark from "../../src-tauri/mark.svg";

  let tabs = $state<Tab[]>([]);
  let current = $state<number>();
  let active = $derived(tabs.find((t) => t.id === current));
  let notice = $state("");
  let menu = $state<{ x: number; y: number; tab?: Tab }>();
  let closing = $state(false);
  let timeout: ReturnType<typeof setTimeout>;
  const entries = commandList(mac);
  let renaming = $state<Tab>();
  let exporting = $state<Tab>();
  const fileActions = [
    "save",
    "saveAs",
    "rename",
    "reveal",
    "copyPath",
    "html",
    "pdf",
    "detach",
    "close",
  ];
  const menuIds = $derived(
    menu?.tab
      ? fileActions
      : [
          "draft",
          "window",
          "openFile",
          "reopen",
          ...fileActions,
          "outline",
          "format",
          "palette",
          "gallery",
          "shortcuts",
          "settings",
        ],
  );
  const items = $derived(menuIds.map((id) => entries.find((entry) => entry.id === id)!));
  const appearance = matchMedia("(prefers-color-scheme: dark)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let systemDark = $state(appearance.matches),
    reduce = $state(reduced.matches);
  let focused = $state(document.hasFocus() && !document.hidden);
  let prefs = $state<Preferences>({ ...defaults });
  let panel = $state(""),
    preview = $state<string>();
  let previewPower = $state<Preferences["intensity"]>();
  const theme = $derived(currentTheme(prefs, systemDark));
  const shown = $derived(preview ? themeById(preview) : theme);
  let find = $state<"find" | "replace" | null>(null);
  let query = $state("");
  let bar = $state<FindBar>();
  function available(action: string, target = active) {
    if (fileActions.includes(action)) {
      if (!target || target.moving || target.saving) return false;
      if (["rename", "reveal", "copyPath"].includes(action) && !target.path) return false;
      if (action === "html" || action === "pdf") return !exporting;
      if (exporting === target && !["copyPath", "reveal"].includes(action)) return false;
    }
    if (action === "split") return !!active?.canSplit;
    if (action === "outline") return active?.format.kind === "markdown";
    if (action === "format") return active?.format.kind === "json";
    if (action.startsWith("tab-")) return !!tabs[Number(action.slice(4))];
    if (["next", "previous"].includes(action)) return tabs.length > 1;
    return (
      !!active ||
      !["close", "detach", "save", "saveAs", "toggle", "find", "replace"].includes(action)
    );
  }
  async function patch(change: Partial<Preferences>) {
    try {
      const next = await invoke<Preferences>("update_preferences", { patch: change });
      prefs = { ...defaults, ...next };
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  $effect(() => applyColors(shown, prefs.font));
  $effect(() => {
    const name = shown.effect,
      power = previewPower ?? prefs.intensity;
    if (!name || power === "off" || reduce || !focused) return;
    let cancelled = false,
      dispose: (() => void) | undefined;
    const timer = setTimeout(
      () =>
        import("../themes/effects")
          .then(({ mountEffect }) => {
            if (!cancelled) dispose = mountEffect(name, power === "light");
          })
          .catch(report),
      preview ? 130 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      dispose?.();
    };
  });
  function dismiss() {
    preview = undefined;
    previewPower = undefined;
    panel = "";
    tick().then(() => {
      if (!panel && !find) focusContent();
    });
  }
  function focusContent() {
    if (active?.view) active.view.focus();
    else document.querySelector<HTMLElement>(".reader")?.focus({ preventScroll: true });
  }
  function check(tab: Tab) {
    if (tabs.includes(tab))
      inspectDisk(tab).catch((e) => {
        if (tabs.includes(tab)) report(e);
      });
  }
  function visibility() {
    focused = document.hasFocus() && !document.hidden;
    if (focused) for (const t of tabs) check(t);
  }
  function system() {
    systemDark = appearance.matches;
    reduce = reduced.matches;
  }
  function report(e: unknown) {
    notice = String(e);
    clearTimeout(timeout);
    timeout = setTimeout(() => (notice = ""), 7000);
  }

  function select(id: number) {
    if (current !== id) find = null;
    current = id;
    menu = undefined;
    tick().then(() =>
      document.getElementById("tab-" + id)?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }
  function add(tab: Tab) {
    tabs.push(tab);
    select(tab.id);
  }
  function remove(tab: Tab) {
    const index = tabs.indexOf(tab);
    if (index < 0) return;
    tabs.splice(index, 1);
    find = null;
    if (current === tab.id) current = tabs[Math.min(index, tabs.length - 1)]?.id;
  }
  async function save(tab: Tab, saveAs = false) {
    if (tab.saving || tab.moving || exporting === tab) return false;
    let overwrite: string | undefined;
    if (!saveAs && tab.conflict?.missing) {
      report("文件已被移除，请另存为。");
      return false;
    }
    if (!saveAs && tab.conflict?.version) {
      const version = tab.conflict.version;
      const choice = await message("磁盘上还有其他修改。用本地内容覆盖这一版本？", {
        title: tab.name,
        kind: "warning",
        buttons: "OkCancel",
      });
      if (choice !== "Ok") return false;
      overwrite = version;
    }
    ++tab.checking;
    tab.saving = true;
    try {
      const text = tab.text;
      const result = await invoke<string | null>("save", { key: tab.id, text, saveAs, overwrite });
      if (!result) return false;
      changePath(tab, result);
      tab.conflict = undefined;
      tab.saved = text;
      return !tab.dirty;
    } finally {
      tab.saving = false;
      check(tab);
    }
  }
  function changePath(tab: Tab, path: string) {
    tab.path = path;
    if (tab.format.kind !== "markdown") tab.outline = false;
    if (!tab.canSplit && tab.split) {
      tab.split = false;
      tab.editing = true;
    }
  }
  async function rename(tab: Tab, name: string) {
    if (!available("rename", tab)) throw Error("文件正在使用，请稍后再试。");
    ++tab.checking;
    tab.saving = true;
    try {
      changePath(tab, await invoke<string>("rename_file", { key: tab.id, name }));
    } finally {
      tab.saving = false;
      check(tab);
    }
  }
  async function exportFile(tab: Tab, format: "html" | "pdf") {
    const snapshot = {
      key: tab.id,
      name: tab.name,
      text: tab.text,
      path: tab.path,
      theme,
      font: prefs.font,
      format,
    };
    exporting = tab;
    try {
      const { standalone } = await import("../export/standalone");
      const { html, warnings, issues } = await standalone(snapshot);
      if (
        warnings &&
        (await message(
          warnings +
            " 处内容无法渲染。保留说明或源码并继续导出？\n\n" +
            issues +
            (warnings > 6 ? "\n…" : ""),
          {
            kind: "warning",
            title: snapshot.name,
            buttons: "OkCancel",
          },
        )) !== "Ok"
      )
        return;
      const dest = await invoke<string | null>("export_document", {
        key: snapshot.key,
        format,
        html,
      });
      if (dest) report("已导出至 " + dest);
    } catch (error) {
      report(format === "pdf" ? String(error) + " 可尝试导出 HTML 后使用系统打印。" : error);
    } finally {
      exporting = undefined;
    }
  }
  async function canClose(tab: Tab) {
    if (tab.saving || tab.moving || exporting === tab) return false;
    if (!tab.dirty) return true;
    select(tab.id);
    const choice = await confirmClose(tab);
    if (choice === "保存" || choice === "Yes") return save(tab);
    return choice === "不保存" || choice === "No";
  }
  async function close(tab: Tab) {
    if (!(await canClose(tab))) return;
    await invoke("close_tab", { key: tab.id });
    remove(tab);
  }
  async function closeWindow(quit: boolean) {
    for (const tab of [...tabs]) if (!(await canClose(tab))) return;
    await invoke("finish_window", { quit });
  }
  async function detach(tab: Tab) {
    if (tab.moving || tab.saving) return;
    tab.moving = true;
    try {
      const history = tab.editor ? (await import("../editor/editor")).serialize(tab) : undefined;
      if (tab === active && (tab.editing || tab.split))
        tab.sourceTop = document.querySelector(".cm-scroller")?.scrollTop ?? tab.sourceTop;
      await invoke("detach", { key: tab.id, snapshot: tab.snapshot(history) });
    } catch (e) {
      tab.moving = false;
      throw e;
    }
  }

  function setMode(tab: Tab, mode: "split" | "edit" | "read") {
    if (tab.moving) return;
    const reader = document.querySelector<HTMLElement>(".reader");
    if (tab.format.kind === "markdown" || tab.format.kind === "csv") {
      if (tab.view && mode !== "edit") tab.pendingLine = sourceLine(tab.view);
      else if (reader && mode !== "read")
        tab.pendingLine = locate(
          measure(reader),
          reader.scrollTop + Math.min(120, reader.clientHeight * 0.2),
          "y",
        );
    }
    find = null;
    if (mode === "split") {
      if (tab.canSplit) tab.split = !tab.split;
    } else {
      tab.split = false;
      tab.editing = mode === "edit";
    }
    tick().then(() => focusContent());
  }
  async function formatJson(tab: Tab) {
    const [{ prettyJson }, { replaceDocument }] = await Promise.all([
      import("../reader/json"),
      import("../editor/editor"),
    ]);
    if (active !== tab || tab.moving || tab.format.kind !== "json") return;
    replaceDocument(tab, prettyJson(tab.text, tab.format.language === "jsonc"));
    tab.editing = true;
    await tick();
    tab.view?.focus();
  }
  async function insert(tab: Tab, items: (File | number)[], position?: number) {
    if (!tab.view || tab.format.kind !== "markdown" || tab.moving) return;
    if (!tab.path && (!(await save(tab)) || tab.format.kind !== "markdown")) return;
    for (const item of items) {
      if (item instanceof File && item.size > 32 * 1024 * 1024)
        throw Error("单张图片不能超过 32 MiB");
      const viewAtStart = tab.view;
      const snapshot = viewAtStart.state.doc;
      const path =
        typeof item === "number"
          ? await invoke<string>("insert_image", { key: tab.id, dropId: item })
          : await invoke<string>("paste_image", new Uint8Array(await item.arrayBuffer()), {
              headers: { "x-document-id": String(tab.id) },
            });
      if (viewAtStart.state.doc !== snapshot) position = undefined;
      const view = tab.view;
      if (!view || active !== tab || tab.moving) {
        report("图片已写入 " + path);
        return;
      }
      const text = "![](" + path + ")";
      const range = view.state.selection.main;
      const start = Math.min(position ?? range.from, view.state.doc.length);
      view.dispatch({
        changes: { from: start, to: position == null ? range.to : start, insert: text },
        selection: { anchor: start + text.length },
        scrollIntoView: true,
        userEvent: "input.paste",
      });
      position = start + text.length;
    }
  }
  function paste(event: ClipboardEvent) {
    if (!active?.view?.hasFocus || active.format.kind !== "markdown" || panel) return;
    const files = Array.from(event.clipboardData?.files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (files.length) {
      event.preventDefault();
      event.stopPropagation();
      insert(active, files).catch(report);
    }
  }
  async function run(action: string, tab = active) {
    menu = undefined;
    if (closing || renaming) return;
    if (fileActions.includes(action) && !available(action, tab)) {
      if (tab && !tab.path) report("请先保存文档。");
      return;
    }
    try {
      if (action.startsWith("theme-")) {
        await patch(chooseTheme(themeById(action.slice(6))));
        return;
      }
      if (action.startsWith("tab-")) {
        const dest = tabs[Number(action.slice(4))];
        if (dest) select(dest.id);
        return;
      }
      switch (action) {
        case "draft":
          add(new Tab(await invoke<number>("draft")));
          break;
        case "window":
          await invoke("new_window");
          break;
        case "openFile":
          await invoke("open_files");
          break;
        case "toggle":
          if (tab) setMode(tab, (tab.split ? tab.view?.hasFocus : tab.editing) ? "read" : "edit");
          break;
        case "split":
          if (tab) setMode(tab, "split");
          break;
        case "reopen":
          await invoke("reopen");
          break;
        case "next":
        case "previous":
          if (tab)
            select(
              tabs[(tabs.indexOf(tab) + (action === "next" ? 1 : -1) + tabs.length) % tabs.length]
                .id,
            );
          break;
        case "gallery":
        case "palette":
        case "shortcuts":
        case "settings":
          panel = action;
          break;
        case "larger":
        case "smaller":
        case "reset":
          await patch({
            font:
              action === "reset"
                ? 17
                : Math.max(12, Math.min(36, prefs.font + (action === "larger" ? 1 : -1))),
          });
          break;
        case "favorites":
          await patch(chooseTheme(themeById(theme.effect ? prefs.favorite : prefs.spectacle)));
          break;
        case "effects":
          if (!theme.effect) report("当前主题没有动效。点击星光图标切换收藏主题。");
          else if (reduce) report("系统已启用减少动态效果。");
          else await patch({ intensity: prefs.intensity === "off" ? prefs.motion : "off" });
          break;
        case "outline":
          if (tab) tab.outline = !tab.outline;
          break;
        case "format":
          if (tab) await formatJson(tab);
          break;
        case "replace":
        case "find":
          if (!tab) return;
          if (action === "replace" && !tab.view) tab.editing = true;
          find = action;
          await tick();
          bar?.focus();
          break;
        case "rename":
          if (tab) renaming = tab;
          break;
        case "reveal":
          if (tab) await invoke("reveal_file", { key: tab.id });
          break;
        case "copyPath":
          if (tab?.path) {
            await navigator.clipboard.writeText(tab.path);
            report("已复制文件路径");
          }
          break;
        case "html":
        case "pdf":
          if (tab) await exportFile(tab, action);
          break;
        case "save":
        case "saveAs":
          if (tab) await save(tab, action === "saveAs");
          break;
        case "detach":
          if (tab) await detach(tab);
          break;
        case "close":
        case "quit":
        case "closeWindow":
          closing = true;
          try {
            if (action === "close" && tab) await close(tab);
            else await closeWindow(action === "quit");
          } finally {
            closing = false;
          }
          break;
      }
    } catch (e) {
      report(e);
    }
  }

  async function receive(msg: Mail) {
    switch (msg.type) {
      case "drop": {
        const tab = active;
        const view = tab?.view;
        const x = msg.x / devicePixelRatio,
          y = msg.y / devicePixelRatio;
        if (
          !tab ||
          !view ||
          tab.format.kind !== "markdown" ||
          !view.dom.contains(document.elementFromPoint(x, y))
        ) {
          report("请把图片拖到 Markdown 源码区。");
          break;
        }
        await insert(tab, msg.ids, view.posAtCoords({ x, y }) ?? view.state.selection.main.from);
        break;
      }
      case "open":
        add(new Tab(msg.id, msg.file));
        break;
      case "focus":
        select(msg.id);
        break;
      case "error":
        report(msg.message);
        break;
      case "receive": {
        const tab = new Tab(msg.id, msg.snapshot);
        tab.moving = true;
        add(tab);
        await tick();
        await invoke("accept");
        tab.moving = false;
        check(tab);
        break;
      }
      case "cancelMove":
      case "moved": {
        const tab = tabs.find((t) => t.id === msg.id);
        if (!tab) break;
        if (msg.type === "moved") remove(tab);
        else {
          tab.moving = false;
          report("转移未完成，文档已保留在原窗口。");
        }
        break;
      }
      default:
        await run(msg.type);
    }
  }
  function keyboard(event: KeyboardEvent) {
    if (renaming || panel || event.isComposing || event.defaultPrevented) return;
    if (event.key === "Escape") {
      menu = undefined;
      notice = "";
      find = null;
      focusContent();
      return;
    }
    const cmd = resolveKey(entries, event, mac);
    if (cmd && available(cmd)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat || cmd === "larger" || cmd === "smaller") run(cmd);
      return;
    }
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !active ||
      active.view?.hasFocus ||
      (event.target as Element)?.closest("button,input,textarea,summary")
    )
      return;
    const reader = document.querySelector<HTMLElement>(".reader");
    if (!reader) return;
    const step =
      event.code === "Space"
        ? reader.clientHeight * 0.85 * (event.shiftKey ? -1 : 1)
        : prefs.jk && event.code === "KeyJ"
          ? 64
          : prefs.jk && event.code === "KeyK"
            ? -64
            : 0;
    if (step) {
      event.preventDefault();
      reader.scrollBy({ top: step, behavior: reduce ? "auto" : "smooth" });
    }
  }
  function context(event: MouseEvent, tab?: Tab) {
    event.preventDefault();
    menu = {
      x: tab ? Math.min(innerWidth - 280, event.clientX) : innerWidth - 280,
      y: tab ? Math.max(6, Math.min(innerHeight - 368, event.clientY)) : 44,
      tab,
    };
  }
  $effect(() => {
    const tab = active;
    win
      .setTitle(tab ? (tab.dirty ? "● " : "") + tab.name + " — MarkPulse" : "MarkPulse")
      .catch(report);
  });
  onMount(() => {
    const subs = [
      subscribe(receive, report),
      listen<number>("disk-change", (e) => {
        const tab = tabs.find((t) => t.id === e.payload);
        if (tab) check(tab);
      }),
      listen<Preferences>("preferences", (e) => (prefs = { ...defaults, ...e.payload })),
    ];
    invoke<Preferences>("preferences")
      .then((next) => {
        prefs = { ...defaults, ...next };
        if (prefs.shortcut && !prefs.registered)
          report("全局唤出键注册失败，可能已被占用。请在设置中重新录制。");
      })
      .catch(report);
    appearance.addEventListener("change", system);
    reduced.addEventListener("change", system);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", visibility);
    window.addEventListener("blur", visibility);
    window.addEventListener("keydown", keyboard, true);
    window.addEventListener("paste", paste, true);
    return () => {
      for (const sub of subs) sub.then((fn) => fn());
      clearTimeout(timeout);
      appearance.removeEventListener("change", system);
      reduced.removeEventListener("change", system);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", visibility);
      window.removeEventListener("blur", visibility);
      window.removeEventListener("keydown", keyboard, true);
      window.removeEventListener("paste", paste, true);
    };
  });
</script>

<svelte:window
  onpointerdown={(e) => {
    if (!(e.target as Element).closest(".menu,.more")) menu = undefined;
  }}
  onblur={() => (menu = undefined)}
/>
<header class:mac data-tauri-drag-region>
  <div class="tabs" data-tauri-drag-region>
    {#each tabs as tab (tab.id)}
      <div class="tab" class:active={tab === active} id={"tab-" + tab.id}>
        <button
          class="tabname"
          aria-pressed={tab === active}
          title={tab.path ?? tab.name}
          onclick={() => select(tab.id)}
          oncontextmenu={(e) => context(e, tab)}
        >
          <FileText size={14} /><span>{tab.name}</span>
        </button>
        <button
          class="close"
          aria-label={"关闭 " + tab.name}
          title={"关闭 " + tab.name}
          onclick={() => run("close", tab)}
        >
          {#if tab.dirty}<i></i>{/if}<X size={13} />
        </button>
      </div>
    {/each}
  </div>
  <button
    class="icon"
    title={"新建文档 " + mod + "N"}
    aria-label="新建文档"
    onclick={() => run("draft")}><Plus size={17} /></button
  >
  <div class="space" data-tauri-drag-region></div>
  {#if active}
    {#if active.format.kind === "markdown"}
      <button
        class="icon compact"
        title="大纲"
        aria-label="大纲"
        aria-pressed={active.outline}
        onclick={() => run("outline")}><ListTree size={17} /></button
      >
    {/if}
    <div class="modes">
      <button
        class:chosen={!active.editing && !active.split}
        title={"阅读 " + mod + "E"}
        aria-label="阅读"
        onclick={() => active && setMode(active, "read")}><BookOpen size={16} /></button
      >
      <button
        class:chosen={active.editing && !active.split}
        title={"源码 " + mod + "E"}
        aria-label="源码"
        onclick={() => active && setMode(active, "edit")}><CodeXml size={17} /></button
      >
      {#if active.canSplit}<button
          class:chosen={active.split}
          title={"双栏分屏 " + mod + "\\"}
          aria-label="双栏分屏"
          onclick={() => run("split")}><Columns2 size={15} /></button
        >{/if}
    </div>
  {/if}
  <button
    class="icon compact"
    title="切换收藏主题"
    aria-label="切换收藏主题"
    onclick={() => run("favorites")}><Sparkles size={16} /></button
  >
  <button class="icon" title="主题画廊" aria-label="主题画廊" onclick={() => run("gallery")}
    ><Palette size={17} /></button
  >
  <button
    class="icon more"
    title="文件菜单"
    aria-label="文件菜单"
    onclick={(e) => (menu ? (menu = undefined) : context(e))}><Ellipsis size={19} /></button
  >
  {#if !mac}
    <div class="system">
      <button aria-label="最小化" onclick={() => win.minimize()}><Minus size={15} /></button>
      <button aria-label="最大化或还原" onclick={() => win.toggleMaximize()}
        ><Square size={12} /></button
      >
      <button aria-label="关闭窗口" onclick={() => win.close()}><X size={16} /></button>
    </div>
  {/if}
</header>
<main inert={closing || active?.moving}>
  {#if active}
    {#key active.id}
      {#if active.conflict && !active.conflict.quiet}
        <div class="conflict" role="status">
          <span
            >{active.conflict.missing
              ? "磁盘文件已移除，当前内容已保留。"
              : "磁盘文件有新版本，本地修改尚未保存。"}</span
          >
          <button
            onclick={() => {
              if (active?.conflict) active.conflict = { ...active.conflict, quiet: true };
            }}>保留本地</button
          >
          {#if !active.conflict.missing}<button
              onclick={() => active && applyExternal(active).catch(report)}>重新加载</button
            >{/if}
          <button onclick={() => run("saveAs")}>另存为</button>
        </div>
      {/if}
      {#if find}<FindBar
          bind:this={bar}
          bind:query
          tab={active}
          replace={find === "replace"}
          close={() => {
            find = null;
            focusContent();
          }}
        />{/if}
      <div class="workspace">
        <Document tab={active} {report} format={() => run("format")} />
      </div>
    {/key}
  {:else}
    <div class="home">
      <img src={mark} width="88" height="88" alt="" />
      <h1>MarkPulse</h1>
      <p>拖入 Markdown 或其他文本文件</p>
      <div class="actions">
        <button onclick={() => run("openFile")}
          ><FolderOpen size={18} />打开文件<kbd>{mod}O</kbd></button
        >
        <button onclick={() => run("draft")}><PenLine size={17} />新建文档<kbd>{mod}N</kbd></button>
      </div>
    </div>
  {/if}
</main>
{#if menu}
  <div class="menu" style:left={menu.x + "px"} style:top={menu.y + "px"}>
    {#each items as item (item.id)}
      <button
        class:group={["rename", "html", "detach", "outline", "palette"].includes(item.id)}
        disabled={!available(item.id, menu.tab ?? active)}
        onclick={() => run(item.id, menu?.tab ?? active)}
      >
        {item.title}<kbd>{human(item.keys, mac)}</kbd>
      </button>
    {/each}
  </div>
{/if}
{#if panel}
  {#key panel}
    <Panel
      {entries}
      {theme}
      {panel}
      {prefs}
      {available}
      {patch}
      preview={(id, power) => {
        preview = id;
        previewPower = power;
      }}
      {run}
      close={dismiss}
    />
  {/key}
{/if}
{#if renaming}
  {@const target = renaming}
  <Rename
    tab={target}
    rename={(name) => rename(target, name)}
    close={() => {
      renaming = undefined;
      focusContent();
    }}
  />
{/if}
{#if exporting && !notice}<div class="notice" role="status">正在导出 {exporting.name}…</div>{/if}
{#if notice}
  <button class="notice" aria-live="polite" onclick={() => (notice = "")}
    >{notice}<X size={16} /></button
  >
{/if}
