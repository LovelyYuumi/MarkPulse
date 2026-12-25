<script lang="ts">
  import { onMount, tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { Search, X, Star, Check, Command, Keyboard, Palette, Settings2 } from "lucide-svelte";
  import {
    themes,
    themeById,
    chooseTheme,
    defaults,
    type Preferences,
    type Theme,
  } from "../themes/catalog";
  import { human, fuzzy, bindingFor, resolveKey, type Entry } from "../commands/registry";
  import { mac } from "../bridge/native";
  let {
    panel,
    entries,
    theme,
    prefs,
    patch,
    preview,
    run,
    close,
    available,
    historyEnabled,
  }: {
    panel: string;
    historyEnabled: boolean;
    entries: Entry[];
    theme: Theme;
    prefs: Preferences;
    patch: (change: Partial<Preferences>) => Promise<boolean>;
    preview: (id?: string, intensity?: Preferences["intensity"]) => void;
    run: (command: string) => void;
    close: () => void;
    available: (command: string) => boolean;
  } = $props();
  let dialog: HTMLDialogElement;
  let search = $state<HTMLInputElement>();
  let query = $state(""),
    index = $state(0),
    selected = $state(0),
    record = $state(false),
    message = $state("");
  let power = $state<Preferences["intensity"]>();
  let results = $derived(
    fuzzy(
      query,
      entries.filter(
        (e) =>
          available(e.id) &&
          (panel !== "tabs" || e.id.startsWith("tab-") || e.id.startsWith("remote-")),
      ),
    ),
  );
  const sections = [
    { title: "简约舒适", offset: 0 },
    { title: "视觉特效", offset: 5 },
  ];
  const intensities = [
    { id: "full", label: "完整" },
    { id: "light", label: "轻度" },
    { id: "off", label: "仅配色" },
  ] as const;
  const modes = [
    { id: "light", label: "浅色" },
    { id: "dark", label: "深色" },
    { id: "system", label: "跟随系统" },
  ] as const;
  function choose(id: string) {
    close();
    if (id.startsWith("theme-") && panel === "gallery") {
      const theme = themeById(id.slice(6));
      patch({
        ...chooseTheme(theme),
        ...(power ? { intensity: power } : {}),
        ...(power && power !== "off" ? { motion: power } : {}),
      });
    } else run(id);
  }
  function show(i: number) {
    selected = (i + themes.length) % themes.length;
    preview(themes[selected].id, power);
  }
  function star(t: Theme) {
    patch(t.effect ? { spectacle: t.id } : { favorite: t.id });
  }
  function intensity(id: Preferences["intensity"]) {
    power = id;
    preview(themes[selected].id, power);
  }
  let candidate = $state("");
  let deadline: ReturnType<typeof setTimeout>;
  async function recording(enabled: boolean) {
    clearTimeout(deadline);
    record = enabled;
    candidate = "";
    try {
      await invoke("recording", { enabled });
    } catch (e) {
      record = false;
      message = String(e);
    }
  }
  async function probe(key: string) {
    candidate = key;
    try {
      await invoke("probe_key", { binding: key });
      if (candidate !== key || !record) return;
      message = "请在 10 秒内再按一次 " + human(key, mac) + "，验证后生效。";
      deadline = setTimeout(() => {
        recording(false);
        message = "没有收到系统按键，原快捷键仍保留。";
      }, 10000);
    } catch (e) {
      recording(false);
      message = String(e);
    }
  }
  async function saveKey(shortcut: string) {
    await recording(false);
    message = (await patch({ shortcut }))
      ? shortcut
        ? "已注册，按下组合键可测试隐藏和唤出。"
        : "全局唤出已停用"
      : "该组合被占用或系统拒绝注册，原快捷键仍保留。";
  }
  function keydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (record) {
      e.stopPropagation();
      e.preventDefault();
      if (e.key === "Escape") {
        recording(false);
        message = "";
        return;
      }
      if (candidate || e.repeat || ["Control", "Alt", "Meta", "Shift"].includes(e.key)) return;
      if (
        (!e.altKey && !e.metaKey && !e.ctrlKey) ||
        !/^(Key[A-Z]|Digit\d|F\d{1,2})$/.test(e.code)
      ) {
        message = "请组合修饰键与字母、数字或功能键。";
        return;
      }
      const key = bindingFor(e);
      if (
        resolveKey(entries, e, mac) ||
        /^(Meta\+(C|V|X|Z|A|M|H)|Alt\+F4|Control\+Alt\+Delete)$/.test(key)
      ) {
        message = "与系统或应用命令冲突，请换一组。";
        return;
      }
      probe(key);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (panel === "palette" || panel === "tabs") {
      if (e.key === "Enter") {
        e.preventDefault();
        if (results[index]) choose(results[index].id);
        return;
      }
      if (!["ArrowDown", "ArrowUp"].includes(e.key) || !results.length) return;
      e.preventDefault();
      index = (index + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      tick().then(() => dialog.querySelector(".highlighted")?.scrollIntoView({ block: "nearest" }));
    }
    if (panel === "gallery") {
      const count = matchMedia("(max-width:620px)").matches ? 2 : 5;
      const step: Record<string, number> = {
        ArrowDown: count,
        ArrowUp: -count,
        ArrowLeft: -1,
        ArrowRight: 1,
      };
      if (
        e.key === "Enter" &&
        (!(e.target instanceof HTMLButtonElement) || e.target.closest(".sample-button,.options"))
      ) {
        e.preventDefault();
        choose("theme-" + themes[selected].id);
      }
      if (step[e.key]) {
        e.preventDefault();
        show(selected + step[e.key]);
        dialog.querySelectorAll<HTMLButtonElement>(".sample-button")[selected]?.focus();
      }
    }
  }
  onMount(() => {
    selected = themes.indexOf(theme);
    dialog.showModal();
    dialog.focus();
    search?.focus();
    const unlisten = listen<boolean>("recorded-key", ({ payload }) => {
      if (payload && candidate && record) {
        saveKey(candidate);
        return;
      }
      message = "当前快捷键已注册，请尝试新组合。";
    });
    return () => {
      if (record) recording(false);
      unlisten.then((f) => f());
      preview();
    };
  });
</script>

<svelte:window
  onkeydown={keydown}
  onblur={() => {
    if (record) recording(false);
  }}
/>
<dialog
  class={panel}
  bind:this={dialog}
  aria-label={panel === "gallery"
    ? "主题画廊"
    : panel === "settings"
      ? "设置"
      : panel === "palette" || panel === "tabs"
        ? "命令面板"
        : "快捷键速查"}
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onpointerdown={(e) => {
    if (e.target === dialog) close();
  }}
>
  <div class="panel-body">
    {#if panel === "palette" || panel === "tabs"}
      <div class="query">
        <Search size={19} /><input
          bind:this={search}
          bind:value={query}
          oninput={() => (index = 0)}
          placeholder={panel === "tabs" ? "按文件名或目录切换标签" : "搜索文件、目录、命令或主题"}
          aria-label="搜索命令"
        /><button class="icon" aria-label="关闭" onclick={close}><X size={17} /></button>
      </div>
      <div class="results">
        {#each results as item, i (item.id)}
          <button
            class="row"
            data-tip={item.id.startsWith("tab-") || item.id.startsWith("remote-")
              ? item.alias.replace(/^标签 tab \d+ |^tab /, "") || undefined
              : undefined}
            class:highlighted={index === i}
            onpointermove={() => (index = i)}
            onclick={() => choose(item.id)}
          >
            {#if item.id.startsWith("theme-")}<i
                style:background={themeById(item.id.slice(6)).paper}
                style:border-color={themeById(item.id.slice(6)).accent}
              ></i>{:else}<Command size={14} />{/if}
            <span class="result-title">{item.title}</span><kbd>{human(item.keys, mac)}</kbd>
          </button>
        {:else}<p>没有匹配的命令</p>{/each}
      </div>
    {:else}
      <div class="panel-top">
        {#if panel === "gallery"}<Palette
            size={19}
          />主题画廊{:else if panel === "settings"}<Settings2 size={19} />设置{:else}<Keyboard
            size={19}
          />快捷键速查{/if}
        <button class="icon" aria-label="关闭" onclick={close}><X size={18} /></button>
      </div>
      {#if panel === "gallery"}
        <div class="scope-note">主题同步到所有窗口 · 白纸阅读仅影响当前标签</div>
        {#each sections as section (section.title)}
          <h3>{section.title}</h3>
          <div class="gallery-grid">
            {#each themes.slice(section.offset, section.offset + 5) as t, i (t.id)}
              {@const favorite = (t.effect ? prefs.spectacle : prefs.favorite) === t.id}
              <div
                class="sample"
                class:selected={selected === i + section.offset}
                style:--sheet={t.paper}
                style:--type={t.ink}
                style:--spot={t.accent}
              >
                <button
                  class="sample-button"
                  aria-label={t.title + " " + t.name}
                  onpointerenter={() => show(i + section.offset)}
                  onfocus={() => show(i + section.offset)}
                  onclick={() => choose("theme-" + t.id)}
                >
                  <span class={"art " + t.id}>
                    <b>Aa<span> 文</span></b><em></em><em></em><code>const π = 3.14</code>
                  </span>
                  <strong
                    >{t.title}{#if selected === i + section.offset}<Check size={14} />{/if}</strong
                  >
                  <small>{t.name}</small>
                </button>
                <button
                  aria-label={"收藏" + t.title}
                  aria-pressed={favorite}
                  data-tip="设为本组快捷收藏"
                  class="star"
                  onclick={() => star(t)}
                  ><Star size={15} fill={favorite ? "currentColor" : "none"} /></button
                >
              </div>
            {/each}
          </div>
        {/each}
        <div class="line">
          特效强度
          <div class="options">
            {#each intensities as v (v.id)}<button
                class:on={(power ?? prefs.intensity) === v.id}
                onclick={() => intensity(v.id)}>{v.label}</button
              >{/each}
          </div>
        </div>
        <div class="line tools-line">
          <button
            class="plain"
            aria-label="切换收藏主题"
            data-hint="在简约与特效收藏之间切换"
            onclick={() => choose("favorites")}>切换收藏主题</button
          ><button class="plain" onclick={() => choose("effects")}>开启或关闭特效</button><button
            class="plain"
            onclick={() => choose("style")}>阅读排版…</button
          >
        </div>
        <div class="notes">
          方向键预览 · 回车应用 · Esc 取消<span>星标切换两组收藏</span>
          <button class="apply" onclick={() => choose("theme-" + themes[selected].id)}
            >应用主题</button
          >
        </div>
      {:else if panel === "shortcuts"}
        <div class="results">
          <div class="row">全局隐藏与唤出<kbd>{human(prefs.shortcut, mac) || "已停用"}</kbd></div>
          {#each entries.filter((e) => e.keys && (!e.id.startsWith("tab-") || e.id === "tab-0")) as item (item.id)}
            <div class="row">
              {item.id === "tab-0" ? "选择第 1–9 个标签" : item.title}<kbd
                >{human(item.keys, mac)}{item.id === "tab-0"
                  ? "…9"
                  : item.id === "palette"
                    ? " / " + (mac ? "⌘⇧P" : "Ctrl+Shift+P")
                    : ""}</kbd
              >
            </div>
          {/each}
          <div class="row">向下 / 向上翻页<kbd>Space / Shift + Space</kbd></div>
          <div class="row">向下 / 向上滚动（设置中开启）<kbd>J / K</kbd></div>
        </div>
      {:else}
        <div class="line">
          版本更新<button class="plain" onclick={() => choose("updateSettings")}
            >检查更新与设置…</button
          >
        </div>
        <h3>阅读</h3>
        <div class="line">
          最近阅读 · 仅此设备
          <div class="options">
            <button class:on={historyEnabled} onclick={() => choose("recent")}
              >{historyEnabled ? "记录中 · 管理…" : "已暂停 · 管理…"}</button
            >
          </div>
        </div>
        <div class="line">
          正文宽度
          <div class="options">
            {#each [620, 760, 920] as width, i (width)}<button
                class:on={prefs.width === width}
                onclick={() => patch({ width })}>{["窄", "标准", "宽"][i]}</button
              >{/each}
          </div>
        </div>
        <div class="line">
          行高
          <div class="options">
            {#each [1.5, 1.76, 2] as leading (leading)}<button
                class:on={prefs.leading === leading}
                onclick={() => patch({ leading })}>{leading}</button
              >{/each}
          </div>
        </div>
        <div class="line">
          段间距
          <div class="options">
            {#each [0.55, 0.92, 1.3] as paragraph, i (paragraph)}<button
                class:on={prefs.paragraph === paragraph}
                onclick={() => patch({ paragraph })}>{["紧凑", "标准", "宽松"][i]}</button
              >{/each}
          </div>
        </div>
        <div class="line">
          图表风格
          <div class="options">
            {#each ["soft", "technical", "original"] as style, i (style)}
              <button
                aria-pressed={prefs.chartStyle === style}
                class:on={prefs.chartStyle === style}
                onclick={() => patch({ chartStyle: style as Preferences["chartStyle"] })}
                >{["柔和现代", "专业工程", "原始样式"][i]}</button
              >
            {/each}
          </div>
        </div>
        <div class="line">
          外观
          <div class="options">
            {#each modes as m (m.id)}<button
                class:on={prefs.mode === m.id}
                onclick={() => patch({ mode: m.id })}>{m.label}</button
              >{/each}
          </div>
        </div>
        <div class="line">
          当前主题<button class="plain" onclick={() => choose("gallery")}
            >{theme.title} · 选择主题</button
          >
        </div>
        <div class="line">
          正文字号
          <div class="options">
            <button data-tip="减小字号" data-command="smaller" onclick={() => run("smaller")}
              >−</button
            ><button data-tip="重置字号" data-command="reset" onclick={() => run("reset")}
              >{prefs.font} px</button
            ><button data-tip="增大字号" data-command="larger" onclick={() => run("larger")}
              >＋</button
            >
          </div>
        </div>
        <div class="line">
          阅读字体
          <div class="options">
            {#each [["sans", "无衬线"], ["serif", "衬线"], ["mono", "等宽"]] as [family, label] (family)}<button
                aria-pressed={prefs.fontFamily === family}
                class:on={prefs.fontFamily === family}
                onclick={() => patch({ fontFamily: family as Preferences["fontFamily"] })}
                >{label}</button
              >{/each}
          </div>
        </div>
        <label class="line"
          >自定义字体
          <input
            class="font-input"
            type="text"
            placeholder="例如 LXGW WenKai"
            value={prefs.customFont}
            onchange={(e) => patch({ customFont: e.currentTarget.value.trim() })}
          /></label
        >
        <label class="line"
          >只读代码与日志显示行号<input
            type="checkbox"
            checked={prefs.showLineNumbers}
            onchange={(e) => patch({ showLineNumbers: e.currentTarget.checked })}
          /></label
        >
        <label class="line"
          >默认允许加载远程 HTTPS 图片<input
            type="checkbox"
            checked={prefs.remoteImages}
            onchange={(e) => patch({ remoteImages: e.currentTarget.checked })}
          /></label
        >
        <label class="line"
          >阅读时用 J / K 滚动<input
            type="checkbox"
            checked={prefs.jk}
            onchange={(e) => patch({ jk: e.currentTarget.checked })}
          /></label
        >
        <h3>窗口与托盘</h3>
        <label class="line"
          >{prefs.trayAvailable ? "关闭窗口时隐藏到托盘" : "托盘当前不可用"}<input
            type="checkbox"
            disabled={!prefs.trayAvailable}
            checked={prefs.tray}
            onchange={(e) => patch({ tray: e.currentTarget.checked })}
          /></label
        >
        <div class="line">
          全局隐藏与唤出
          <button
            class="plain"
            class:record
            onclick={() => {
              message = "";
              recording(!record);
            }}
            >{record
              ? candidate
                ? human(candidate, mac)
                : "按下新组合键 · Esc 取消"
              : human(prefs.shortcut, mac) || "点击录制"}</button
          >
        </div>
        <div class="notes">
          {message ||
            (!prefs.registered && prefs.shortcut
              ? "快捷键未注册，可能被占用。请重新录制。"
              : "点击组合键开始录制。")}
        </div>
        <div class="line">
          <button class="plain" onclick={() => saveKey(defaults.shortcut)}>恢复默认</button><button
            class="plain"
            onclick={() => saveKey("")}>停用全局快捷键</button
          >
        </div>
      {/if}
    {/if}
  </div>
</dialog>

<style>
  .scope-note {
    font-size: 12px;
    color: var(--muted);
    padding: 0 4px 2px;
  }
  .tools-line {
    gap: 10px;
    flex-wrap: wrap;
  }
  .result-title {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    min-width: 0;
  }

  dialog {
    border: 1px solid var(--edge);
    padding: 0;
    border-radius: 18px;
    color: var(--ink);
    background: var(--paper);
    box-shadow:
      0 24px 86px #05172f38,
      0 2px 12px #09152c18;
    width: min(490px, 94vw);
    max-height: 90vh;
    outline: none;
  }
  dialog::backdrop {
    background: #10192638;
  }
  dialog.gallery {
    width: min(842px, 95vw);
  }
  dialog.palette,
  dialog.tabs {
    width: min(540px, 94vw);
    margin: 12vh auto auto;
  }
  .panel-body {
    padding: 22px 25px;
  }
  .panel-top,
  .query,
  .line,
  .row,
  .notes,
  .options {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .panel-top {
    font-size: 18px;
    font-weight: 620;
  }
  .panel-top button,
  .notes span {
    margin-left: auto;
  }
  h3 {
    font-size: 13px;
    color: var(--muted);
    margin: 20px 0 11px;
    font-weight: 520;
  }
  .gallery-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
  }
  .sample {
    position: relative;
    border: 1px solid var(--edge);
    border-radius: 11px;
    overflow: hidden;
  }
  .sample.selected {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .sample-button {
    width: 100%;
    align-items: stretch;
    text-align: left;
    flex-direction: column;
    padding-bottom: 11px;
  }
  .sample-button strong,
  .sample-button small {
    padding: 0 10px;
  }
  .sample-button strong {
    font-size: 13px;
    margin: 10px 0 3px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .sample-button small,
  .notes {
    color: var(--muted);
    font-size: 12px;
  }
  .art {
    background: var(--sheet);
    color: var(--type);
    padding: 13px;
    width: 100%;
    height: 99px;
    border-bottom: 1px solid var(--edge);
  }
  .art b {
    font:
      650 23px/1.1 Georgia,
      serif;
    display: block;
    margin-bottom: 9px;
  }
  .art b span {
    font:
      500 15px "PingFang SC",
      sans-serif;
  }
  .art em {
    display: block;
    background: currentColor;
    opacity: 0.35;
    height: 3px;
    border-radius: 4px;
    width: 78%;
    margin-bottom: 5px;
  }
  .art em + em {
    width: 52%;
    opacity: 0.18;
  }
  .art code {
    font: 10px var(--mono);
    color: var(--spot);
  }
  .aurora {
    background:
      radial-gradient(ellipse at 85% 10%, #299b8e, transparent 64%),
      radial-gradient(ellipse at 20% 85%, #5433ab, transparent 63%), var(--sheet);
  }
  .neon {
    background:
      repeating-linear-gradient(90deg, #7b73fe2b 0 1px, transparent 1px 14px),
      linear-gradient(145deg, #101325 45%, #6b237c);
    box-shadow: inset 0 -2px var(--spot);
  }
  .space {
    background:
      radial-gradient(circle, #ccdeff 0 1px, transparent 1px) 0 0/37px 29px,
      linear-gradient(32deg, #080d1d, #352d68);
  }
  .crt {
    background: repeating-linear-gradient(#00ab4219 0 1px, transparent 1px 3px), var(--sheet);
    text-shadow: 0 0 6px #58ee97;
  }
  .sakura {
    background:
      radial-gradient(circle at 80% 70%, #fffb 0 8%, transparent 11%),
      radial-gradient(circle at 55% 27%, #fff9 0 6%, transparent 9%),
      linear-gradient(120deg, #fff6f7, #ffc3da);
  }
  .star {
    position: absolute;
    top: 6px;
    right: 5px;
    width: 26px;
    height: 26px;
    color: var(--spot);
    border-radius: 50%;
    background: var(--sheet);
  }
  .star:hover {
    box-shadow: 0 0 0 1px currentColor;
  }
  .line {
    justify-content: space-between;
    min-height: 46px;
    border-top: 1px solid var(--edge);
  }
  .gallery .line {
    margin-top: 22px;
    padding-top: 10px;
  }
  .notes {
    margin-top: 8px;
    line-height: 1.6;
  }
  .options {
    gap: 2px;
    background: var(--soft);
    padding: 3px;
    border-radius: 9px;
  }
  .options button,
  .plain {
    padding: 7px 12px;
    border-radius: 7px;
    font-size: 13px;
  }
  .on,
  .plain {
    color: var(--accent);
    background: var(--paper);
    box-shadow: 0 1px 4px #0001;
  }
  .plain {
    background: var(--tint);
  }
  .record {
    outline: 2px solid var(--accent);
  }
  input {
    accent-color: var(--accent);
  }
  .font-input {
    width: 170px;
    padding: 5px 9px;
    border: 1px solid var(--edge);
    border-radius: 7px;
    background: var(--soft);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    outline: none;
  }
  .font-input:focus-visible {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--tint);
  }
  .palette .panel-body,
  .tabs .panel-body {
    padding: 0;
  }
  .query {
    padding: 12px 17px;
    border-bottom: 1px solid var(--edge);
    color: var(--muted);
  }
  .query input {
    min-width: 0;
    flex: 1;
    padding: 7px 0;
    font-size: 16px;
    background: none;
    color: var(--ink);
    border: 0;
    outline: none;
  }
  .results {
    padding: 9px;
    max-height: 62vh;
    overflow: auto;
  }
  .results p {
    color: var(--muted);
    text-align: center;
    padding: 25px;
  }
  .row {
    justify-content: flex-start;
    padding: 0 12px;
    width: 100%;
    height: 37px;
    border-radius: 8px;
    font-size: 13px;
  }
  .row i {
    width: 14px;
    height: 14px;
    border: 2px solid;
    border-radius: 50%;
  }
  .highlighted {
    color: var(--accent);
    background: var(--tint);
  }
  @media (max-width: 620px) {
    .gallery-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .sample .art {
      height: 64px;
    }
    .art em {
      display: none;
    }
    .panel-body {
      padding: 15px;
    }
    .notes span {
      display: none;
    }
  }
  .apply {
    color: var(--paper);
    background: var(--accent);
    padding: 7px 13px;
    border-radius: 7px;
    font-weight: 550;
  }
</style>
