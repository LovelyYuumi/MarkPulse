<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { invoke } from "@tauri-apps/api/core";
  import {
    Plus,
    X,
    Minus,
    Square,
    FileText,
    File as PaperIcon,
    FolderOpen,
    PenLine,
    Ellipsis,
    BookOpen,
    CodeXml,
    Columns2,
    ListTree,
    Palette,
    Search,
    Pin,
    ChevronDown,
    ArrowLeft,
    Check,
    AlertCircle,
    Maximize2,
    Minimize2,
    PanelLeft,
    FolderTree,
    Sparkles,
  } from "lucide-svelte";
  import { mac, win, mod, subscribe, confirmClose, type Mail } from "../bridge/native";
  import Updates from "./Updates.svelte";
  import { blocker, sessionViews } from "./update";
  import { emptyHistory, readPercent, type Recent } from "../documents/recent";
  import RecentFiles from "./Recent.svelte";
  import { attachTips } from "./tips";
  import {
    names,
    position,
    restore,
    selectedRange,
    lineAt,
    sourceAnchor,
    type OpenFile,
  } from "../documents/navigation";
  import { Tab } from "../documents/tab.svelte";
  import { listen } from "@tauri-apps/api/event";
  import { message } from "@tauri-apps/plugin-dialog";
  import PdfTools from "./PdfTools.svelte";
  import { pdfZoom } from "../reader/pdf";
  import Rename from "./Rename.svelte";
  import ConflictDiff from "./ConflictDiff.svelte";
  import Sidebar from "./Sidebar.svelte";
  import Document, { type OutlineSnapshot } from "./Document.svelte";
  import type { FolderSnapshot, SidebarTab } from "../documents/folder";
  import Panel from "./Panel.svelte";
  import FindBar from "./FindBar.svelte";
  import { applyExternal, inspectDisk } from "../documents/external";
  import { sourceLine, locate, measure } from "../sync/scroll";
  import { commandList, human, resolveKey } from "../commands/registry";
  import {
    applyColors,
    chooseTheme,
    themeById,
    currentTheme,
    defaults,
    readingFontStack,
    type Preferences,
  } from "../themes/catalog";
  import mark from "../../src-tauri/mark.svg";

  let tabs = $state<Tab[]>([]);
  let current = $state<number>();
  let active = $derived(tabs.find((t) => t.id === current));
  let notice = $state("");
  let menu = $state<{ x: number; y: number; tab?: Tab; pdf?: boolean }>();
  let menuEl = $state<HTMLElement>();
  let diffTab = $state<Tab>();
  let closing = $state(false);
  let sidebarOpen = $state(false);
  let sidebarTab = $state<SidebarTab>("files");
  let folder = $state.raw<FolderSnapshot | null>(null);
  let folderRefreshToken = $state(0);
  let docRef = $state<Document>();
  const pendingSearchJump = new SvelteMap<string, { line: number; query: string }>();
  let outlineSnap = $state<OutlineSnapshot>({
    toc: [],
    charts: [],
    activeHeading: 0,
    stats: { words: 0, chars: 0, lines: 0, minutes: 0 },
  });
  let updateLock: number | undefined;
  let changesInFlight = 0;
  function unlockUpdate(token: number) {
    if (updateLock !== token) return;
    updateLock = undefined;
    document.body.inert = false;
  }
  async function prepareUpdate(token: number) {
    const tab = blocker(tabs);
    const blocked = !!(tab || changesInFlight || renaming || exporting || closing || updateLock);
    try {
      if (blocked) {
        if (tab && !tab.moving) select(tab.id, false);
        if (panel === "updates" || panel === "updateSettings") dismiss();
        report(
          tab?.dirty
            ? "请先保存「" + tab.name + "」，再安装更新。"
            : "请先处理文件变更或等待操作完成。",
        );
      } else {
        updateLock = token;
        document.body.inert = true;
      }
      await invoke("update_response", {
        token,
        views: blocked ? null : sessionViews(tabs, current, capture),
      });
    } catch (e) {
      unlockUpdate(token);
      report(e);
    }
  }
  let timeout: ReturnType<typeof setTimeout>;
  const bindings = commandList(mac);
  let files = $state.raw<OpenFile[]>([]);
  let historyData = $state.raw<Recent>(emptyHistory);
  let back = $state<number[]>([]);
  let focusMode = $state(false),
    headerVisible = $state(false);
  let progress = $state<number>();
  let progressTimer: ReturnType<typeof setTimeout>, headerTimer: ReturnType<typeof setTimeout>;
  let lastSearch = $state("");
  let dragging = $state<Tab>(),
    suppress = false;
  const otherFiles = $derived(files.filter((f) => !tabs.some((t) => t.id === f.id)));
  const suffix = $derived(names([...tabs, ...otherFiles]));
  function label(t: OpenFile) {
    const tail = suffix.get(t.id);
    return (t.name ?? t.path?.split(/[\\/]/).pop() ?? "") + (tail ? " · " + tail : "");
  }
  const pdfOnly = [
    "rotateLeft",
    "rotateRight",
    "thumbnails",
    "bookmarks",
    "continuous",
    "single",
    "spread",
    "fitWidth",
    "fitPage",
  ];
  const pdfNames: Record<string, string> = {
    larger: "放大 PDF",
    smaller: "缩小 PDF",
    reset: "实际大小",
    find: "查找 PDF",
  };
  const entries = $derived([
    ...bindings
      .filter((e) => !e.id.startsWith("tab-"))
      .map((e) => ({
        ...e,
        title:
          (active?.isPdf ? pdfNames[e.id] : undefined) ??
          (e.id === "focusMode" && focusMode
            ? "退出专注阅读"
            : e.id === "pin" && active?.pinned
              ? "取消固定"
              : e.title),
      })),
    ...tabs.map((t, i) => ({
      id: "tab-" + i,
      title: (t.pinned ? "固定 · " : "") + label(t),
      alias: "标签 tab " + (i + 1) + " " + (t.path ?? ""),
      keys: bindings.find((e) => e.id === "tab-" + i)?.keys ?? "",
    })),
    ...otherFiles.map((t) => ({
      id: "remote-" + t.id,
      title: label(t) + " · 其他窗口",
      alias: "tab " + t.path,
      keys: "",
    })),
    ...(folder
      ? folder.files
          .filter(
            (f) =>
              !tabs.some((t) => t.path === f.path) && !otherFiles.some((o) => o.path === f.path),
          )
          .map((f) => ({
            id: "ws-" + f.path,
            title: f.name,
            alias: "file 文件 工作区 " + f.relative,
            keys: "",
          }))
      : []),
  ]);
  async function refreshFiles() {
    const next = await invoke<OpenFile[]>("documents");
    if (Array.isArray(next)) files = next;
  }
  function capture(tab: Tab) {
    const el = document.querySelector<HTMLElement>(".reader");
    if (tab === active && el && !tab.isPdf) {
      tab.readTop = el.scrollTop;
      tab.readLine = tab.canSplit && el.scrollTop > 0 ? lineAt(el) : 1;
    }
    if (tab === active && !tab.isPdf) {
      const viewport = el ?? tab.view?.scrollDOM;
      if (viewport) tab.percent = readPercent(viewport);
    }
    return position(tab);
  }
  function hideChrome() {
    clearTimeout(headerTimer);
    headerTimer = setTimeout(() => {
      if (!menu && !panel) headerVisible = false;
    }, 650);
  }
  function activity(event: Event) {
    const scroller = event.target;
    if (!(scroller instanceof HTMLElement) || !scroller.matches(".reader,.cm-scroller") || !active)
      return;
    if (!active.isPdf && !active.split && !active.editing) {
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max > 0)
        progress = Math.round(Math.max(0, Math.min(100, (100 * scroller.scrollTop) / max)));
      clearTimeout(progressTimer);
      progressTimer = setTimeout(() => (progress = undefined), 880);
    }
  }
  function dragTab(e: PointerEvent, tab: Tab) {
    if (e.button !== 0 || tab.moving) return;
    const node = e.currentTarget as HTMLElement;
    const strip = node.closest(".tabs")!;
    const start = e.clientX;
    node.setPointerCapture(e.pointerId);
    node.onpointermove = (event) => {
      if (!dragging && Math.abs(event.clientX - start) < 6) return;
      dragging = tab;
      const box = strip.getBoundingClientRect();
      if (event.clientX < box.left + 22) strip.scrollLeft -= 16;
      if (event.clientX > box.right - 22) strip.scrollLeft += 16;
      const other = tabs.find((t) => {
        if (t === tab || t.pinned !== tab.pinned) return false;
        const r = document.getElementById("tab-" + t.id)?.getBoundingClientRect();
        if (!r) return false;
        const fromIdx = tabs.indexOf(tab);
        const toIdx = tabs.indexOf(t);
        const mid = r.left + r.width / 2;
        return fromIdx < toIdx
          ? event.clientX > mid && event.clientX <= r.right
          : event.clientX < mid && event.clientX >= r.left;
      });
      if (!other) return;
      const to = tabs.indexOf(other);
      tabs.splice(tabs.indexOf(tab), 1);
      tabs.splice(to, 0, tab);
    };
    node.onlostpointercapture = () => {
      node.onpointermove = null;
      if (dragging) {
        suppress = true;
        setTimeout(() => (suppress = false), 50);
        dragging = undefined;
      }
    };
  }
  function togglePin(tab: Tab) {
    tabs.splice(tabs.indexOf(tab), 1);
    tab.pinned = !tab.pinned;
    tabs.splice(tabs.filter((t) => t.pinned).length, 0, tab);
    select(tab.id);
  }
  function bulkTargets(tab: Tab, right: boolean) {
    return tabs.filter((t, i) => t !== tab && !t.pinned && (!right || i > tabs.indexOf(tab)));
  }
  async function closeGroup(tab: Tab, right: boolean) {
    closing = true;
    try {
      const group = bulkTargets(tab, right);
      for (const item of group) if (!(await canClose(item))) return;
      for (const item of group) {
        await invoke("close_tab", { key: item.id, position: capture(item) });
        remove(item);
      }
      select(tab.id);
    } finally {
      closing = false;
    }
  }
  function endFind() {
    if (active?.query) lastSearch = active.query;
    find = null;
    focusContent();
  }
  function showFind(tab: Tab, replace: boolean) {
    const reader = document.querySelector<HTMLElement>(".reader");
    const selected = selectedRange(reader);
    const cm = tab.view?.state;
    const picked =
      selected?.toString() ?? (cm ? cm.sliceDoc(cm.selection.main.from, cm.selection.main.to) : "");
    let seed: Range | number | undefined;
    if (!find && picked.trim() && picked.length <= 160 && !picked.includes("\n")) {
      tab.query = picked;
      tab.matchIndex = 0;
      seed = selected?.cloneRange() ?? cm?.selection.main.from;
      if (selected) {
        const anchor = sourceAnchor(tab.text, selected);
        if (cm) seed = anchor?.from;
        else tab.seek = anchor;
        window.getSelection()?.removeAllRanges();
      }
    }
    if (replace && !tab.view) {
      const seek = tab.seek;
      setMode(tab, "edit");
      tab.seek = seek;
      seed = undefined;
    }
    find = replace ? "replace" : "find";
    tick().then(() => bar?.focus(seed));
  }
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
  const menuTarget = $derived(menu?.tab ?? active);
  const menuIds = $derived(
    menu?.tab
      ? ["pin", "rename", "reveal", "copyPath", "saveAs", "detach", "others", "right", "close"]
      : menu?.pdf
        ? [
            "fitWidth",
            "fitPage",
            "reset",
            "rotateLeft",
            "rotateRight",
            "single",
            "continuous",
            "spread",
            "thumbnails",
            "bookmarks",
          ]
        : menuTarget?.isPdf
          ? [
              "openFile",
              "recent",
              "reopen",
              "find",
              "thumbnails",
              "bookmarks",
              "fitWidth",
              "fitPage",
              "rotateRight",
              "reveal",
              "copyPath",
              "focusMode",
              "palette",
              "updates",
              "settings",
            ]
          : !menuTarget
            ? [
                "draft",
                "window",
                "openFile",
                "openFolder",
                "recent",
                "reopen",
                "palette",
                "shortcuts",
                "updates",
                "settings",
              ]
            : [
                "draft",
                "window",
                "openFile",
                "openFolder",
                "recent",
                "reopen",
                "save",
                "saveAs",
                "rename",
                "reveal",
                "copyPath",
                "html",
                "pdf",
                "find",
                "replace",
                "outline",
                "charts",
                "format",
                "style",
                "focusMode",
                "palette",
                "shortcuts",
                "updates",
                "settings",
              ],
  );
  const items = $derived(
    menuIds
      .filter((id) => !menuTarget?.isPdf || !pdfBlocked.includes(id))
      .filter(
        (id) =>
          !["outline", "charts", "format", "focusMode"].includes(id) || available(id, menuTarget),
      )
      .map((id) => entries.find((e) => e.id === id)!),
  );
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

  let bar = $state<FindBar>();
  const paperReading = $derived(
    active?.format.kind === "markdown" && active.whiteSheet && !active.editing && !active.split,
  );
  const pdfBlocked = [
    "save",
    "saveAs",
    "html",
    "pdf",
    "rename",
    "toggle",
    "split",
    "replace",
    "format",
    "outline",
  ];
  function available(action: string, target = active) {
    if (action === "tabs") return tabs.length + otherFiles.length > 0;
    if (action === "pin") return !!target;
    if (action === "others" || action === "right")
      return !!target && bulkTargets(target, action === "right").length > 0;
    if (action === "back") return back.length > 0;
    if (action === "focusMode") return !!target && (!target.editing || target.split || focusMode);
    if (pdfOnly.includes(action)) return !!target?.isPdf;
    if (target?.isPdf && ["edit", "read"].includes(action)) return false;
    if (target?.isPdf && action === "style") return false;
    if (target?.isPdf && pdfBlocked.includes(action)) return false;
    if (fileActions.includes(action)) {
      if (!target || target.moving || target.saving) return false;
      if (["rename", "reveal", "copyPath"].includes(action) && !target.path) return false;
      if (action === "html" || action === "pdf") return !exporting;
      if (exporting === target && !["copyPath", "reveal"].includes(action)) return false;
    }
    if (action === "split") return !!active?.canSplit;
    if (action === "paper")
      return target?.format.kind === "markdown" && !target.editing && !target.split;
    if (action === "live") return target?.format.kind === "markdown" && !target.isPdf;
    if (action === "outline" || action === "charts") return target?.format.kind === "markdown";
    if (action === "format") return target?.format.kind === "json";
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
  $effect(() => {
    applyColors(shown, prefs.font);
    const style = document.documentElement.style;
    style.setProperty("--width", prefs.width + "px");
    style.setProperty("--leading", String(prefs.leading));
    style.setProperty("--paragraph", prefs.paragraph + "em");
    style.setProperty(
      "--reading-font",
      readingFontStack(prefs.fontFamily, prefs.customFont, shown.id),
    );
  });
  $effect(() => {
    if (!active || (active.editing && !active.split)) focusMode = false;
  });
  $effect(() => {
    if (focusMode && !panel && !menu) hideChrome();
  });
  $effect(() => {
    const name = shown.effect,
      power = previewPower ?? prefs.intensity;
    if (active?.isPdf || paperReading) return;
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
  let missingSource = $state<number>();
  function report(e: unknown) {
    missingSource = String(e).startsWith("找不到链接文件") ? active?.id : undefined;
    notice = String(e);
    clearTimeout(timeout);
    timeout = setTimeout(() => (notice = ""), 7000);
  }

  function select(id: number, touch = true) {
    if (touch && historyData.enabled && tabs.some((t) => t.id === id && t.path && !t.moving))
      invoke("visit_tab", { key: id }).catch(report);
    if (current !== id) {
      if (active) {
        if (active.query) lastSearch = active.query;
        active.seek = undefined;
        const position = capture(active);
        if (active.path && historyData.enabled && !active.moving)
          invoke("remember_view", { key: active.id, position }).catch(() => {});
        active.pdfFind = false;
      }
      find = null;
      progress = undefined;
    }
    current = id;
    menu = undefined;
    tick().then(() =>
      document.getElementById("tab-" + id)?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
  }
  function add(tab: Tab) {
    if (tab.pinned) tabs.splice(tabs.filter((t) => t.pinned).length, 0, tab);
    else tabs.push(tab);
    select(tab.id, false);
  }
  function remove(tab: Tab) {
    const index = tabs.indexOf(tab);
    if (index < 0) return;
    tabs.splice(index, 1);
    if (current === tab.id) find = null;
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
      tab.justSaved = true;
      setTimeout(() => (tab.justSaved = false), 1300);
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
      theme: paperReading ? themeById("white") : theme,
      chartStyle: prefs.chartStyle,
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
    await invoke("close_tab", { key: tab.id, position: capture(tab) });
    remove(tab);
  }
  async function closeWindow(quit: boolean) {
    for (const tab of [...tabs]) if (!(await canClose(tab))) return;
    for (const tab of tabs)
      if (tab.path) await invoke("remember_view", { key: tab.id, position: capture(tab) });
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

  function setMode(tab: Tab, mode: "split" | "edit" | "live" | "read") {
    if (tab.moving || tab.view?.composing) return;
    const reader = document.querySelector<HTMLElement>(".reader");
    if (!tab.view && reader && mode !== "read") {
      const range = selectedRange(reader);
      const target = (range ? sourceAnchor(tab.text, range) : undefined) ?? tab.seek;
      const line = target?.line ?? (tab.canSplit ? lineAt(reader) : 1);
      tab.pendingLine = line;
      const old = tab.editor?.selection.main;
      const oldLine = old && tab.editor?.doc.lineAt(old.head).number;
      const anchors = tab.canSplit && oldLine ? measure(reader) : [];
      const y = oldLine && anchors.length ? locate(anchors, oldLine, "line") : undefined;
      const visible =
        y != null && y >= reader.scrollTop && y < reader.scrollTop + reader.clientHeight;
      tab.pendingCursor =
        target ?? (visible || !tab.canSplit ? undefined : { from: -1, to: -1, line });
      if (!find || mode === "split") tab.seek = undefined;
    } else if (tab.view && mode !== "edit" && mode !== "live" && tab.canSplit)
      tab.pendingLine = sourceLine(tab.view);
    find = null;
    if (mode === "split") {
      if (tab.canSplit) {
        if (!tab.split) {
          tab.beforeSplitEditing = tab.editing;
          tab.split = true;
        } else {
          tab.split = false;
          tab.editing = tab.beforeSplitEditing ?? false;
        }
      }
    } else if (mode === "live") {
      tab.split = false;
      tab.editing = true;
      tab.live = true;
    } else if (mode === "edit") {
      tab.split = false;
      tab.editing = true;
      tab.live = false;
    } else {
      tab.split = false;
      tab.editing = false;
    }
    tick().then(() => {
      if (!find) focusContent();
    });
  }
  async function modifying(action: () => Promise<void>) {
    if (updateLock) return;
    changesInFlight++;
    try {
      await action();
    } finally {
      changesInFlight--;
    }
  }
  async function formatJson(tab: Tab) {
    return modifying(() => formatBuffer(tab));
  }
  async function formatBuffer(tab: Tab) {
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
    return modifying(() => insertImages(tab, items, position));
  }
  async function insertImages(tab: Tab, items: (File | number)[], position?: number) {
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
    if (closing || renaming || updateLock) return;
    if (action === "recent") {
      if (panel === "recent") {
        dismiss();
        return;
      }
      if (tab?.path && !tab.moving)
        await invoke("remember_view", { key: tab.id, position: capture(tab) }).catch(report);
      panel = "recent";
      invoke<Recent>("recents")
        .then((next) => {
          if (next) historyData = next;
        })
        .catch(report);
      return;
    }
    if (action === "updates" || action === "updateSettings") {
      panel = action;
      return;
    }
    if (tab?.isPdf && pdfOnly.includes(action)) {
      if (action === "rotateLeft" || action === "rotateRight")
        tab.rotation = (tab.rotation + (action === "rotateRight" ? 90 : 270)) % 360;
      if (action === "fitPage" || action === "fitWidth")
        tab.pdfZoom = action === "fitWidth" ? 0 : -1;
      if (action === "bookmarks" || action === "thumbnails") {
        tab.bookmarks = action === "bookmarks";
        tab.pdfSidebar = true;
      }
      if (["continuous", "single", "spread"].includes(action))
        tab.layout = ["continuous", "single", "spread"].indexOf(action);
      return;
    }
    if (tab?.isPdf) {
      if (pdfBlocked.includes(action) || action === "edit") {
        report("PDF 仅支持阅读，原文件不会被修改。");
        return;
      }
      if (["larger", "smaller", "reset"].includes(action)) {
        pdfZoom(tab, action);
        return;
      }
      if (action === "find") {
        tab.pdfFind = true;
        tab.pdfFindFocus?.();
        await tick();
        document.querySelector<HTMLInputElement>(".pdf-find input")?.select();
        return;
      }
    }
    if (fileActions.includes(action) && !available(action, tab)) {
      if (tab && !tab.path) report("请先保存文档。");
      return;
    }
    try {
      if (action.startsWith("ws-")) {
        await invoke("open_workspace_file", { path: action.slice(3) });
        return;
      }
      if (action.startsWith("remote-")) {
        await invoke("focus_document", { key: Number(action.slice(7)) });
        return;
      }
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
        case "read":
        case "edit":
          if (tab && !tab.isPdf) setMode(tab, action);
          break;
        case "style":
          panel = "settings";
          break;
        case "pin":
          if (tab) togglePin(tab);
          break;
        case "others":
        case "right":
          if (tab) await closeGroup(tab, action === "right");
          break;
        case "back": {
          const id = back.pop();
          if (id != null) {
            if (tabs.some((t) => t.id === id)) select(id);
            else await invoke("focus_document", { key: id });
          }
          break;
        }
        case "focusMode":
          if (available(action)) {
            focusMode = !focusMode;
            headerVisible = false;
            focusContent();
          }
          break;
        case "draft":
          add(new Tab(await invoke<number>("draft")));
          break;
        case "window":
          await invoke("new_window");
          break;
        case "openFile":
          await invoke("open_files");
          break;
        case "openFolder": {
          const snap = await invoke<FolderSnapshot | null>("pick_folder");
          if (snap) {
            folder = snap;
            folderRefreshToken++;
            sidebarOpen = true;
            sidebarTab = "files";
          }
          break;
        }
        case "revealFolder":
          if (tab?.path) {
            const snap = await invoke<FolderSnapshot>("open_folder_for_tab", { key: tab.id });
            folder = snap;
            folderRefreshToken++;
            sidebarOpen = true;
            sidebarTab = "files";
          }
          break;
        case "sidebar":
          sidebarOpen = !sidebarOpen;
          break;
        case "searchWorkspace":
          sidebarOpen = true;
          sidebarTab = "search";
          break;
        case "toggle":
          if (tab) {
            const leaveEdit = tab.split ? !!tab.view?.hasFocus : tab.editing;
            if (leaveEdit) setMode(tab, "read");
            else setMode(tab, tab.format.kind === "markdown" ? "live" : "edit");
          }
          break;
        case "live":
          if (tab && tab.format.kind === "markdown" && !tab.isPdf) {
            if (!tab.editing || tab.split) setMode(tab, "live");
            else setMode(tab, tab.live ? "edit" : "live");
          }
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
        case "tabs":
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
          if (!theme.effect) report("当前主题没有动效。可在主题画廊切换收藏主题。");
          else if (reduce) report("系统已启用减少动态效果。");
          else await patch({ intensity: prefs.intensity === "off" ? prefs.motion : "off" });
          break;
        case "paper":
          if (tab && available(action, tab)) tab.whiteSheet = !tab.whiteSheet;
          break;
        case "charts":
          if (tab) {
            tab.outline = true;
            tab.chartIndex = true;
            sidebarOpen = true;
            sidebarTab = "charts";
          }
          break;
        case "outline":
          if (tab) {
            const next = !(sidebarOpen && (sidebarTab === "outline" || sidebarTab === "charts"));
            tab.outline = next;
            sidebarOpen = next;
            if (next) sidebarTab = tab.chartIndex ? "charts" : "outline";
          }
          break;
        case "format":
          if (tab) await formatJson(tab);
          break;
        case "replace":
        case "find":
          if (!tab) return;
          showFind(tab, action === "replace");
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
          if (action !== "close" && (await invoke<boolean>("install_update", { mode: action })))
            return;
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
    const viewer = document.querySelector<HTMLDialogElement>(".media-viewer[open]");
    if (viewer && ["find", "larger", "smaller", "reset", "close"].includes(msg.type)) {
      const key = (
        { find: "f", larger: "+", smaller: "-", reset: "0", close: "Escape" } as Record<
          string,
          string
        >
      )[msg.type];
      viewer.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      return;
    }
    switch (msg.type) {
      case "drop": {
        const tab = active;
        if (!tab || tab.format.kind !== "markdown") {
          report("请先打开 Markdown 文档再拖入图片。");
          break;
        }
        let view = tab.view;
        const x = msg.x / devicePixelRatio,
          y = msg.y / devicePixelRatio;
        if (!view || !view.dom.contains(document.elementFromPoint(x, y))) {
          setMode(tab, "edit");
          await tick();
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          view = tab.view;
          if (!view) {
            report("请把图片拖到 Markdown 源码区。");
            break;
          }
          await insert(tab, msg.ids, view.state.selection.main.from);
          break;
        }
        await insert(tab, msg.ids, view.posAtCoords({ x, y }) ?? view.state.selection.main.from);
        break;
      }
      case "open":
      case "focus": {
        const tab =
          msg.type === "open" ? new Tab(msg.id, msg.file) : tabs.find((t) => t.id === msg.id);
        if (!tab) break;
        const jumpTarget = tab.path ? pendingSearchJump.get(tab.path) : undefined;
        if (jumpTarget && tab.path) {
          pendingSearchJump.delete(tab.path);
          tab.query = jumpTarget.query;
          tab.pendingLine = jumpTarget.line;
        }
        if (msg.type === "open") {
          restore(tab, msg.position);
          if (jumpTarget) tab.pendingLine = jumpTarget.line;
          add(tab);
        } else {
          select(tab.id);
          if (jumpTarget) tick().then(() => docRef?.jumpToLine(jumpTarget.line));
        }
        if (msg.from != null && msg.from !== tab.id) back = [...back.slice(-29), msg.from];
        if (msg.anchor) {
          if (tab.isPdf) {
            const match = msg.anchor.match(/^page=(\d+)$/i);
            if (match) {
              tab.pdfPage = Number(match[1]);
              tab.pdfOffset = 0;
              tab.pdfGoto?.(tab.pdfPage);
            }
          } else {
            tab.pendingLine = undefined;
            tab.editing = false;
            tab.split = false;
            tab.hash = msg.anchor;
          }
        }
        break;
      }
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
    if (
      renaming ||
      panel ||
      event.isComposing ||
      event.defaultPrevented ||
      document.querySelector(".media-viewer[open],.output-dialog[open]")
    )
      return;
    if (event.key === "Escape") {
      if (menu) {
        menu = undefined;
        return;
      }
      if (active?.pdfFind) {
        active.pdfCancel?.();
        active.pdfFind = false;
        focusContent();
        return;
      }
      if (find) {
        bar?.cancel();
        return;
      }
      if (focusMode) {
        focusMode = false;
        return;
      }
      notice = "";
      find = null;
      focusContent();
      return;
    }
    const cmd = resolveKey(bindings, event, mac);
    // While editing Markdown, Mod+K belongs to CodeMirror's insert-link command.
    if (
      cmd === "palette" &&
      event.code === "KeyK" &&
      active?.view?.hasFocus &&
      active.format.kind === "markdown"
    )
      return;
    if (
      active?.isPdf &&
      !cmd &&
      !event.metaKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !(event.target instanceof Element && event.target.closest("input,button")) &&
      ["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.code)
    ) {
      event.preventDefault();
      const n =
        event.code === "Home"
          ? 1
          : event.code === "End"
            ? active.pdfCount
            : active.pdfPage + (["ArrowRight", "PageDown"].includes(event.code) ? 1 : -1);
      active.pdfGoto?.(n);
      return;
    }
    if (active?.isPdf && cmd && pdfBlocked.includes(cmd)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) report("PDF 仅支持阅读，原文件不会被修改。");
      return;
    }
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
      (event.target as Element)?.closest('button,input,textarea,summary,[role="button"]')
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
      active.seek = undefined;
      reader.scrollBy({ top: step, behavior: reduce ? "auto" : "smooth" });
    }
  }
  function pdfChoice(action: string, tab: Tab) {
    if (!tab.isPdf) return false;
    return [
      ["continuous", "single", "spread"][tab.layout],
      tab.pdfZoom === 0
        ? "fitWidth"
        : tab.pdfZoom === -1
          ? "fitPage"
          : tab.pdfZoom === 1
            ? "reset"
            : "",
      tab.pdfSidebar ? (tab.bookmarks ? "bookmarks" : "thumbnails") : "",
    ].includes(action);
  }
  function context(event: MouseEvent, tab?: Tab, pdf = false) {
    event.preventDefault();
    menu = {
      x: tab || pdf ? Math.min(innerWidth - 280, event.clientX) : innerWidth - 280,
      pdf,
      y: tab ? Math.max(6, Math.min(innerHeight - 368, event.clientY)) : 44,
      tab,
    };
    tick().then(() => menuEl?.focus({ preventScroll: true }));
  }
  function menuKeydown(event: KeyboardEvent) {
    if (!menuEl) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(
      menuEl.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'),
    );
    if (!buttons.length) return;
    event.preventDefault();
    event.stopPropagation();
    const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : event.key === "ArrowDown"
            ? (currentIdx + 1) % buttons.length
            : (currentIdx - 1 + buttons.length) % buttons.length;
    buttons[nextIdx].focus();
  }
  function scrollTabs(event: WheelEvent) {
    const strip = event.currentTarget as HTMLElement;
    if (strip.scrollWidth <= strip.clientWidth) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      strip.scrollLeft += event.deltaY;
      event.preventDefault();
    }
  }
  $effect(() => {
    const tab = active;
    win
      .setTitle(tab ? (tab.dirty ? "● " : "") + label(tab) + " — MarkPulse" : "MarkPulse")
      .catch(report);
  });
  onMount(() => {
    const stopTips = attachTips(mac, bindings);
    refreshFiles().catch(report);
    invoke<Recent>("recents")
      .then((data) => {
        if (data) historyData = data;
      })
      .catch(report);
    document.addEventListener("scroll", activity, true);
    const subs = [
      listen<number>("update-prepare", (e) => prepareUpdate(e.payload)),
      listen<number>("update-unlock", (e) => unlockUpdate(e.payload)),
      listen<Recent>("recent-changed", (e) => (historyData = e.payload)),
      listen("system-history-error", () => report("系统最近文件菜单更新失败。应用内历史仍可用。")),
      listen("history-error", () => report("无法写入最近记录，请检查配置目录权限。")),
      listen("documents-changed", () => refreshFiles().catch(report)),
      listen("folder-changed", () => {
        if (!folder) return;
        invoke<FolderSnapshot>("folder_refresh")
          .then((snap) => {
            if (snap) {
              folder = snap;
              folderRefreshToken++;
            }
          })
          .catch(() => {});
      }),
      subscribe(receive, report),
      listen<number>("disk-change", (e) => {
        const tab = tabs.find((t) => t.id === e.payload);
        if (tab?.isPdf) {
          tab.revision++;
        } else if (tab) check(tab);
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
      stopTips();
      clearTimeout(headerTimer);
      clearTimeout(progressTimer);
      document.removeEventListener("scroll", activity, true);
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
  onwheel={(e) => {
    if (active && !find && (e.target as Element).closest(".reader")) active.seek = undefined;
  }}
  onpointermove={(e) => {
    if (focusMode && e.clientY < 6) {
      headerVisible = true;
      clearTimeout(headerTimer);
    } else if (focusMode && headerVisible && e.clientY > 53) {
      headerVisible = false;
    }
  }}
  onpointerdown={(e) => {
    if (active && (e.target as Element).closest(".reader")) active.seek = undefined;
    if (!(e.target as Element).closest(".menu,.more")) menu = undefined;
  }}
  onblur={() => (menu = undefined)}
/>
<header
  class:immersed={focusMode}
  class:revealed={headerVisible || !!menu}
  class:mac
  class:pdfbar={active?.isPdf}
  data-tauri-drag-region
>
  {#if back.length}<button
      class="icon"
      data-command="back"
      aria-label="返回上篇"
      onclick={() => run("back")}><ArrowLeft size={16} /></button
    >{/if}
  <button
    class="icon"
    data-command="sidebar"
    aria-label="左侧边栏"
    aria-pressed={sidebarOpen}
    data-tip={sidebarOpen ? "隐藏侧栏" : "显示侧栏"}
    onclick={() => run("sidebar")}><PanelLeft size={16} /></button
  >
  <div class="tabs" data-tauri-drag-region onwheel={scrollTabs}>
    {#each tabs as tab (tab.id)}
      <div
        class="tab"
        class:active={tab === active}
        class:pinned={tab.pinned}
        class:dragging={dragging === tab}
        id={"tab-" + tab.id}
      >
        <button
          class="tabname"
          aria-pressed={tab === active}
          data-tip={label(tab)}
          data-hint={tab.path ?? "尚未保存到磁盘"}
          onpointerdown={(e) => dragTab(e, tab)}
          onauxclick={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              run("close", tab);
            }
          }}
          onclick={() => {
            if (!suppress) select(tab.id);
          }}
          oncontextmenu={(e) => context(e, tab)}
        >
          {#if tab.pinned}<Pin size={13} />{:else}<FileText size={14} />{/if}<span>{tab.name}</span
          >{#if suffix.get(tab.id)}<small>· {suffix.get(tab.id)}</small>{/if}
        </button>
        {#if tab.conflict?.quiet}<button
            class="warning"
            data-tip="磁盘冲突尚未处理"
            aria-label="重新查看文件冲突"
            onclick={() => {
              select(tab.id);
              if (tab.conflict) tab.conflict = { ...tab.conflict, quiet: false };
            }}><AlertCircle size={14} /></button
          >{/if}
        <button
          class="close"
          class:saved={tab.justSaved && !tab.dirty}
          aria-label={"关闭 " + tab.name}
          data-tip={"关闭 " + label(tab)}
          data-command={tab === active ? "close" : undefined}
          onclick={() => run("close", tab)}
        >
          {#if tab.dirty}<i></i>{/if}{#if tab.justSaved && !tab.dirty}<Check size={14} />{:else}<X
              size={13}
            />{/if}
        </button>
      </div>
    {/each}
  </div>
  <button class="icon" data-command="draft" aria-label="新建文档" onclick={() => run("draft")}
    ><Plus size={17} /></button
  >
  {#if tabs.length > 1 || otherFiles.length}<button
      class="icon"
      aria-label="全部标签"
      data-command="tabs"
      data-hint="按名称或目录搜索所有窗口"
      onclick={() => run("tabs")}><ChevronDown size={16} /></button
    >{/if}
  <div class="space" data-tauri-drag-region></div>
  {#if active?.isPdf}
    <PdfTools
      tab={active}
      options={(e) => (menu?.pdf ? (menu = undefined) : context(e, undefined, true))}
      find={() => (active?.pdfFind ? (active.pdfFind = false) : run("find"))}
    />
  {:else if active}
    {#if active.format.kind === "markdown"}
      {#if !active.editing && !active.split}
        <button
          class="icon sheet-switch"
          aria-label="白纸阅读"
          aria-pressed={active.whiteSheet}
          data-tip={active.whiteSheet ? "恢复主题纸色" : "白纸阅读"}
          data-hint="仅当前标签"
          onclick={() => run("paper")}><PaperIcon size={16} /></button
        >
      {/if}
      <button
        class="icon compact"
        data-tip="文档大纲"
        data-command="outline"
        aria-label="大纲"
        aria-pressed={sidebarOpen && (sidebarTab === "outline" || sidebarTab === "charts")}
        onclick={() => run("outline")}><ListTree size={17} /></button
      >
    {/if}
    <div class="modes">
      <button
        class:chosen={!active.editing && !active.split}
        aria-pressed={!active.editing && !active.split}
        data-tip="阅读"
        data-command="toggle"
        aria-label="阅读"
        onclick={() => active && setMode(active, "read")}
        ><BookOpen size={16} /><span>阅读</span></button
      >
      {#if active.format.kind === "markdown"}
        <button
          class:chosen={active.editing && active.live && !active.split}
          aria-pressed={active.editing && active.live && !active.split}
          data-tip="实时编辑（所见即所得）"
          data-command="live"
          aria-label="实时编辑"
          onclick={() => active && setMode(active, "live")}
          ><Sparkles size={15} /><span>实时</span></button
        >
      {/if}
      <button
        class:chosen={active.editing &&
          (!active.live || active.format.kind !== "markdown") &&
          !active.split}
        aria-pressed={active.editing &&
          (!active.live || active.format.kind !== "markdown") &&
          !active.split}
        data-tip={active.format.kind === "markdown" ? "编辑 Markdown 源码" : "编辑源码"}
        data-command="toggle"
        aria-label="源码"
        onclick={() => active && setMode(active, "edit")}
        ><CodeXml size={17} /><span>源码</span></button
      >
      {#if active.canSplit}<button
          class:chosen={active.split}
          aria-pressed={active.split}
          data-command="split"
          aria-label="双栏分屏"
          onclick={() => run("split")}><Columns2 size={15} /><span>分屏</span></button
        >{/if}
    </div>
  {/if}
  {#if active && !active.isPdf}<button
      class="icon quick-find"
      aria-label="查找"
      data-command="find"
      onclick={() => (find ? endFind() : run("find"))}><Search size={16} /></button
    >{/if}
  {#if active && available("focusMode")}<button
      class="icon zen"
      aria-label={focusMode ? "退出专注阅读" : "专注阅读"}
      data-command="focusMode"
      data-hint={focusMode ? "按 Esc 退出" : "移到窗口顶部唤回工具栏"}
      onclick={() => run("focusMode")}
      >{#if focusMode}<Minimize2 size={15} />{:else}<Maximize2 size={15} />{/if}</button
    >{/if}
  <button
    class="icon palette-icon"
    data-tip="外观与排版"
    data-command="gallery"
    data-hint="主题、收藏与动效 · 所有窗口"
    aria-label="主题画廊"
    onclick={() => run("gallery")}><Palette size={17} /></button
  >
  <button
    class="icon more"
    data-tip="更多操作"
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
<main class:immersed={focusMode} inert={closing || active?.moving}>
  <div class="shell-body">
    {#if sidebarOpen}
      <Sidebar
        activeTab={sidebarTab}
        onTabChange={(next) => {
          sidebarTab = next;
          if (active && (next === "outline" || next === "charts")) {
            active.outline = true;
            active.chartIndex = next === "charts";
          }
        }}
        workspace={folder}
        activePath={active?.path ?? null}
        hasSavedDoc={!!active?.path && !active?.moving}
        onPickFolder={() => void run("openFolder")}
        onOpenCurrentDir={() => void run("revealFolder")}
        onCloseFolder={() => {
          invoke("close_folder").catch(() => {});
          folder = null;
        }}
        onRefreshFolder={() => {
          invoke<FolderSnapshot>("folder_refresh")
            .then((snap) => {
              folder = snap;
              folderRefreshToken++;
            })
            .catch(report);
        }}
        onOpenFile={(path) => {
          invoke("open_workspace_file", { path }).catch(report);
        }}
        onOpenSearchHit={(path, line, query) => {
          const existing = tabs.find((t) => t.path === path);
          if (existing) {
            existing.query = query;
            existing.pendingLine = line;
            select(existing.id);
            tick().then(() => docRef?.jumpToLine(line));
            return;
          }
          pendingSearchJump.set(path, { line, query });
          invoke("open_workspace_file", { path }).catch((err) => {
            pendingSearchJump.delete(path);
            report(err);
          });
        }}
        onClose={() => {
          sidebarOpen = false;
          if (active) active.outline = false;
        }}
        {report}
        isMarkdown={active?.format.kind === "markdown"}
        toc={outlineSnap.toc}
        charts={outlineSnap.charts}
        activeHeading={outlineSnap.activeHeading}
        stats={outlineSnap.stats}
        onJumpLine={(line) => docRef?.jumpToLine(line)}
        onOutlineScrollPause={() => docRef?.pauseOutlineFollow()}
        refreshToken={folderRefreshToken}
      />
    {/if}
    <div class="main-pane">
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
              {#if !active.conflict.missing && active.conflict.text != null}<button
                  onclick={() => {
                    diffTab = active;
                  }}>查看差异</button
                >{/if}
              {#if !active.conflict.missing}<button
                  onclick={() => active && applyExternal(active).catch(report)}>重新加载</button
                >{/if}
              <button onclick={() => run("saveAs")}>另存为</button>
            </div>
          {/if}
          {#if find}<FindBar
              bind:this={bar}
              previous={lastSearch}
              showReplace={() => run("replace")}
              tab={active}
              replace={find === "replace"}
              close={endFind}
            />{/if}
          <div class="workspace">
            {#if active.isPdf}
              {#key active.revision}
                {#if !active.moving}
                  {#await import("../reader/PdfReader.svelte")}
                    <p class="pdf-loading">正在打开 PDF…</p>
                  {:then pdf}
                    <pdf.default tab={active} previous={lastSearch} />
                  {:catch error}
                    <p class="pdf-loading">PDF 阅读器加载失败 · {String(error)}</p>
                  {/await}
                {/if}
              {/key}
            {:else}
              <Document
                bind:this={docRef}
                options={{
                  theme: paperReading ? themeById("white") : shown,
                  style: prefs.chartStyle,
                }}
                tab={active}
                {report}
                allowRemoteImages={prefs.remoteImages}
                showLineNumbers={prefs.showLineNumbers}
                outlineActive={sidebarOpen && (sidebarTab === "outline" || sidebarTab === "charts")}
                onOutlineChange={(snap) => (outlineSnap = snap)}
                format={() => run("format")}
              />
            {/if}
          </div>
        {/key}
      {:else}
        <div class="home" class:hasRecent={historyData.enabled && historyData.items.length > 0}>
          <img src={mark} width="88" height="88" alt="" />
          <h1>MarkPulse</h1>
          <p>拖入 Markdown、PDF 或其他文本文件</p>
          <div class="actions">
            <button onclick={() => run("openFile")}
              ><FolderOpen size={18} />打开文件<kbd>{mod}O</kbd></button
            >
            <button onclick={() => run("openFolder")}><FolderTree size={17} />打开文件夹</button>
            <button onclick={() => run("draft")}
              ><PenLine size={17} />新建文档<kbd>{mod}N</kbd></button
            >
          </div>
          <RecentFiles data={historyData} show={() => run("recent")} />
        </div>
      {/if}
    </div>
  </div>
  {#if progress != null && active && !active.isPdf && !active.editing && !active.split}<div
      class="progress-hint"
    >
      {progress}%
    </div>{/if}
</main>
{#if menu}
  <div
    class="menu"
    role="menu"
    tabindex="-1"
    bind:this={menuEl}
    onkeydown={menuKeydown}
    style:left={menu.x + "px"}
    style:top={menu.y + "px"}
  >
    {#each items as item (item.id)}
      <button
        role="menuitem"
        class:group={[
          "rename",
          "save",
          "html",
          "find",
          "detach",
          "others",
          "palette",
          "rotateLeft",
          "single",
          "thumbnails",
        ].includes(item.id)}
        class:marked={menuTarget && pdfChoice(item.id, menuTarget)}
        data-tip={!available(item.id, menuTarget)
          ? ["rename", "reveal", "copyPath"].includes(item.id) && !menuTarget?.path
            ? "请先保存文档"
            : ["right", "others"].includes(item.id)
              ? "没有其他未固定的标签"
              : "当前操作暂不可用"
          : undefined}
        disabled={!available(item.id, menu.tab ?? active)}
        onclick={() => run(item.id, menu?.tab ?? active)}
      >
        {item.id === "pin" && menuTarget?.pinned
          ? "取消固定"
          : item.id === "pin"
            ? "固定标签"
            : item.title}{#if menuTarget && pdfChoice(item.id, menuTarget)}<Check
            size={13}
          />{/if}<kbd>{human(item.keys, mac)}</kbd>
      </button>
    {/each}
  </div>
{/if}
<Updates
  remember={historyData.enabled}
  manual={panel === "updates" || panel === "updateSettings"}
  checkNow={panel === "updates"}
  close={dismiss}
  blocked={!!panel || !!menu || !!renaming || focusMode || !!notice || closing}
/>
{#if panel === "recent"}
  <RecentFiles data={historyData} full show={() => run("recent")} close={dismiss} />
{:else if panel && panel !== "updates" && panel !== "updateSettings"}
  {#key panel}
    <Panel
      {entries}
      historyEnabled={historyData.enabled}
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
{#if diffTab && diffTab.conflict?.text != null}
  {@const target = diffTab}
  {@const diskText = diffTab.conflict.text}
  <ConflictDiff
    name={target.name}
    localText={target.text}
    {diskText}
    keep={() => {
      if (target.conflict) target.conflict = { ...target.conflict, quiet: true };
      diffTab = undefined;
    }}
    reload={() => {
      diffTab = undefined;
      applyExternal(target).catch(report);
    }}
    saveAs={() => {
      diffTab = undefined;
      run("saveAs", target);
    }}
    close={() => (diffTab = undefined)}
  />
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
  <div class="notice" aria-live="polite">
    {notice}
    {#if missingSource}<button
        onclick={() => {
          const key = missingSource;
          notice = "";
          invoke("reveal_file", { key }).catch(report);
        }}>{mac ? "在 Finder 中显示原文" : "在资源管理器中显示原文"}</button
      >{/if}
    <button aria-label="关闭提示" onclick={() => (notice = "")}><X size={16} /></button>
  </div>
{/if}
