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
    Save,
    ArrowUpRight,
    AppWindow,
    CopyPlus,
    FilePlus2,
  } from "lucide-svelte";
  import {
    mac,
    win,
    mod,
    subscribe,
    confirmClose,
    type Command,
    type Mail,
  } from "../bridge/native";
  import { Tab } from "../documents/tab.svelte";
  import Reader from "../reader/Reader.svelte";
  import TextReader from "../reader/TextReader.svelte";
  import mark from "../../src-tauri/mark.svg";

  let tabs = $state<Tab[]>([]);
  let current = $state<number>();
  let active = $derived(tabs.find((t) => t.id === current));
  let notice = $state("");
  let menu = $state<{ x: number; y: number; tab?: Tab }>();
  let closing = $state(false);
  let timeout: ReturnType<typeof setTimeout>;
  const shift = mac ? "⇧" : "Shift+";
  const items = [
    ["draft", "新建文档", "N", FilePlus2],
    ["window", "新建窗口", shift + "N", AppWindow],
    ["openFile", "打开文件…", "O", FolderOpen],
    ["save", "保存", "S", Save],
    ["saveAs", "另存为…", shift + "S", CopyPlus],
    ["detach", "移至独立新窗口", shift + "D", ArrowUpRight],
    ["close", "关闭标签", "W", X],
  ] as const;
  function report(e: unknown) {
    notice = String(e);
    clearTimeout(timeout);
    timeout = setTimeout(() => (notice = ""), 7000);
  }

  function select(id: number) {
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
    if (current === tab.id) current = tabs[Math.min(index, tabs.length - 1)]?.id;
  }
  async function save(tab: Tab, saveAs = false) {
    if (tab.saving || tab.moving) return false;
    tab.saving = true;
    try {
      const text = tab.text;
      const result = await invoke<string | null>("save", { key: tab.id, text, saveAs });
      if (!result) return false;
      tab.path = result;
      tab.saved = text;
      return !tab.dirty;
    } finally {
      tab.saving = false;
    }
  }
  async function canClose(tab: Tab) {
    if (tab.saving || tab.moving) return false;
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
      if (tab === active && tab.editing)
        tab.sourceTop = document.querySelector(".cm-scroller")?.scrollTop ?? tab.sourceTop;
      await invoke("detach", { key: tab.id, snapshot: tab.snapshot(history) });
    } catch (e) {
      tab.moving = false;
      throw e;
    }
  }

  async function run(action: Command, tab = active) {
    menu = undefined;
    if (closing) return;
    try {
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
          if (tab && !tab.moving) tab.editing = !tab.editing;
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
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === "Escape") {
      menu = undefined;
      notice = "";
      return;
    }
    if (event.ctrlKey && event.key === "Tab" && active) {
      event.preventDefault();
      select(
        tabs[(tabs.indexOf(active) + (event.shiftKey ? -1 : 1) + tabs.length) % tabs.length].id,
      );
      return;
    }
    if (!(mac ? event.metaKey : event.ctrlKey) || event.altKey) return;
    if (/^Digit[1-9]$/.test(event.code)) {
      const tab = tabs[Number(event.code.at(-1)) - 1];
      if (tab) {
        event.preventDefault();
        select(tab.id);
      }
      return;
    }
    const shortcuts: Record<string, Command> = event.shiftKey
      ? { KeyS: "saveAs", KeyN: "window", KeyD: "detach" }
      : { KeyE: "toggle", KeyS: "save", KeyW: "close", KeyN: "draft", KeyO: "openFile" };
    const cmd = shortcuts[event.code];
    if (cmd) {
      event.preventDefault();
      if (!event.repeat) run(cmd);
    }
  }
  function context(event: MouseEvent, tab?: Tab) {
    event.preventDefault();
    menu = {
      x: Math.min(innerWidth - 258, event.clientX),
      y: Math.min(innerHeight - 282, event.clientY),
      tab,
    };
  }
  function editor(node: HTMLElement, tab: Tab) {
    let instance: ReturnType<typeof import("../editor/editor").mountEditor> | undefined;
    let destroyed = false;
    $effect(() => {
      const language = tab.format.language;
      instance?.setLanguage(language).catch(report);
    });
    import("../editor/editor")
      .then(({ mountEditor }) => {
        if (destroyed) return;
        instance = mountEditor(node, tab);
        return instance.setLanguage(tab.format.language);
      })
      .catch(report);
    return {
      destroy() {
        destroyed = true;
        instance?.destroy();
      },
    };
  }
  $effect(() => {
    const tab = active;
    win
      .setTitle(tab ? (tab.dirty ? "● " : "") + tab.name + " — MarkPulse" : "MarkPulse")
      .catch(report);
  });
  onMount(() => {
    const stop = subscribe(receive, report);
    return () => {
      clearTimeout(timeout);
      stop.then((fn) => fn());
    };
  });
</script>

<svelte:window
  onkeydown={keyboard}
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
    <div class="modes">
      <button
        class:chosen={!active.editing}
        title={"阅读 " + mod + "E"}
        aria-label="阅读"
        onclick={() => {
          if (active && !active.moving) active.editing = false;
        }}><BookOpen size={16} /></button
      >
      <button
        class:chosen={active.editing}
        title={"源码 " + mod + "E"}
        aria-label="源码"
        onclick={() => {
          if (active && !active.moving) active.editing = true;
        }}><CodeXml size={17} /></button
      >
    </div>
  {/if}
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
      {#if active.editing}
        <div class="source" use:editor={active}></div>
      {:else if active.format.kind === "markdown"}
        <Reader tab={active} {report} />
      {:else}
        <TextReader tab={active} />
      {/if}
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
    {#each items as [key, title, binding, Icon] (key)}
      <button
        disabled={!active && ["save", "saveAs", "detach", "close"].includes(key)}
        onclick={() => run(key, menu?.tab ?? active)}
      >
        <Icon size={16} />{title}<kbd>{mod}{binding}</kbd>
      </button>
    {/each}
  </div>
{/if}
{#if notice}
  <button class="notice" aria-live="polite" onclick={() => (notice = "")}
    >{notice}<X size={16} /></button
  >
{/if}
