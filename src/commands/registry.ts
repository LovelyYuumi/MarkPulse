import { themes } from "../themes/catalog";

export function commandList(mac: boolean) {
  const mod = mac ? "Meta" : "Control";
  const list = [
    ["draft", "新建文档", "Mod+N", "new"],
    ["window", "新建窗口", "Mod+Shift+N", "new window"],
    ["openFile", "打开文件…", "Mod+O", "open"],
    ["openFolder", "打开文件夹…", "Mod+Alt+O", "folder workspace 目录 工作区"],
    ["sidebar", "切换左侧边栏", "Mod+Shift+B", "sidebar panel 侧栏 工作区"],
    ["searchWorkspace", "在文件夹中搜索", "Mod+Shift+G", "search workspace find files 全文搜索"],
    ["revealFolder", "在左侧栏打开当前目录", "", "folder current directory"],
    ["save", "保存", "Mod+S", "save"],
    ["saveAs", "另存为…", "Mod+Shift+S", "save as"],
    ["rename", "重命名…", "F2", "rename"],
    [
      "reveal",
      mac ? "在 Finder 中显示" : "在文件资源管理器中显示",
      "Mod+Shift+R",
      "reveal folder explorer",
    ],
    ["copyPath", "复制文件路径", "", "copy path"],
    ["html", "导出 HTML…", "Mod+Shift+E", "export html"],
    ["pdf", "导出 PDF…", "Mod+Alt+P", "export pdf"],
    ["close", "关闭标签", "Mod+W", "close tab"],
    ["recent", "最近阅读", "Mod+Shift+H", "recent history 历史 固定文件"],
    ["updates", "检查更新…", "", "updates version 版本"],
    ["reopen", "恢复最近关闭的文件", "Mod+Shift+T", "reopen"],
    ["detach", "移至独立新窗口", "Mod+Shift+D", "detach"],
    ["next", "下一个标签", "Control+Tab", "next"],
    ["previous", "上一个标签", "Control+Shift+Tab", "previous"],
    ["toggle", "切换阅读与编辑", "Mod+E", "edit read 源码 实时预览"],
    ["live", "切换实时预览与纯源码", "Mod+Shift+M", "live preview wysiwyg 实时预览 源码"],
    ["focusMode", "专注阅读", "Mod+Shift+F", "zen focus"],
    ["tabs", "全部标签", "Mod+Shift+A", "switch tabs 文件"],
    ["pin", "固定标签", "", "pin tab"],
    ["others", "关闭其他标签", "", "close others"],
    ["right", "关闭右侧标签", "", "close right"],
    ["back", "返回上篇", "Mod+BracketLeft", "back"],
    ["thumbnails", "页面缩略图", "", "thumbnails"],
    ["bookmarks", "PDF 书签", "", "bookmarks 目录"],
    ["fitPage", "适合整页", "", "fit page"],
    ["fitWidth", "适合宽度", "", "fit width"],
    ["rotateLeft", "向左旋转", "", "rotate left"],
    ["rotateRight", "向右旋转", "", "rotate right"],
    ["continuous", "连续阅读", "", "continuous"],
    ["single", "单页阅读", "", "single"],
    ["spread", "双页阅读", "", "spread"],
    ["style", "阅读排版", "", "typography 行高 段间距 宽度"],
    ["split", "切换双栏分屏", "Mod+Backslash", "split"],
    ["paper", "切换白纸阅读", "", "white paper preview"],
    ["charts", "图表目录", "", "mermaid diagrams 图表导航"],
    ["outline", "切换文档大纲", "Mod+Shift+O", "outline toc"],
    ["gallery", "主题画廊", "Mod+Shift+L", "theme gallery"],
    ["effects", "开启或关闭特效", "Mod+Alt+L", "effects"],
    ["favorites", "切换收藏主题", "", "favorite"],
    ["larger", "增大字号", "Mod+Equal", "zoom in"],
    ["smaller", "减小字号", "Mod+Minus", "zoom out"],
    ["reset", "重置字号", "Mod+0", "zoom reset"],
    ["palette", "命令面板", "Mod+K", "command palette"],
    ["shortcuts", "快捷键速查", "Mod+Slash", "shortcuts"],
    ["find", "查找", "Mod+F", "find"],
    ["replace", "查找替换", mac ? "Mod+Alt+F" : "Mod+H", "replace"],
    ["settings", "设置", "Mod+Comma", "settings preferences"],
    ["format", "格式化 JSON / JSONC", "", "format"],
    ["quit", "退出 MarkPulse", mac ? "Mod+Q" : "", "quit"],
    ...Array.from({ length: 9 }, (_, i) => [
      "tab-" + i,
      "切换到第 " + (i + 1) + " 个标签",
      "Mod+" + (i + 1),
      "tab",
    ]),
    ...themes.map((t) => ["theme-" + t.id, "主题 · " + t.title, "", t.name]),
  ];
  return list.map(([id, title, keys, alias]) => ({
    id,
    title,
    keys: keys.replace("Mod", mod),
    alias,
  }));
}
export type Entry = ReturnType<typeof commandList>[number];
const names: Record<string, string> = {
  BracketLeft: "[",
  Backslash: "\\",
  Slash: "/",
  Minus: "−",
  Equal: "=",
  Comma: ",",
  KeyM: "M",
};
export function human(binding: string, mac: boolean) {
  const modifiers: Record<string, string> = mac
    ? { Meta: "⌘", Control: "⌃", Alt: "⌥", Shift: "⇧" }
    : { Control: "Ctrl", Meta: "Win" };
  return binding
    .split("+")
    .map((k) => modifiers[k] ?? names[k] ?? k.replace(/^(Key|Digit)/, ""))
    .join(mac ? "" : "+");
}
export function bindingFor(e: KeyboardEvent) {
  return [
    e.metaKey && "Meta",
    e.ctrlKey && "Control",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    e.code.replace(/^(Key|Digit)/, ""),
  ]
    .filter(Boolean)
    .join("+");
}
export function resolveKey(entries: Entry[], e: KeyboardEvent, mac: boolean) {
  if (e.isComposing || e.getModifierState?.("AltGraph")) return;
  const key = bindingFor(e);
  if (!key) return;
  const mod = mac ? "Meta" : "Control";
  if (key === mod + "+Shift+P") return "palette";
  if (key === mod + "+Shift+Equal") return "larger";
  return entries.find((item) => item.keys === key)?.id;
}
export function fuzzy(query: string, items: Entry[]) {
  const term = query.toLowerCase().replace(/\s/g, "");
  if (!term) return items;
  return items
    .flatMap((item) => {
      const value = (item.title + " " + item.alias + " " + item.id).toLowerCase();
      let offset = 0,
        score = 0;
      for (const char of term) {
        const next = value.indexOf(char, offset);
        if (next < 0) return [];
        score += next - offset;
        offset = next + 1;
      }
      return [{ item, score: score - (value.includes(term) ? 20 : 0) }];
    })
    .sort((a, b) => a.score - b.score)
    .map((x) => x.item);
}
