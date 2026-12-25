export type ChartStyle = "soft" | "technical" | "original";
export type FontFamily = "sans" | "serif" | "mono";
export interface Theme {
  id: string;
  name: string;
  title: string;
  dark: boolean;
  paper: string;
  ink: string;
  accent: string;
  code: string;
  keyword: string;
  string: string;
  danger: string;
  warning: string;
  success: string;
  findBg: string;
  findText: string;
  findCurrentBg: string;
  findCurrentText: string;
  effect?: string;
}
export const themes: Theme[] = [
  {
    id: "white",
    name: "Paper White",
    title: "纸白",
    dark: false,
    paper: "#ffffff",
    ink: "#23262c",
    accent: "#2457b8",
    code: "#994355",
    keyword: "#7840a8",
    string: "#14644d",
    danger: "#c62828",
    warning: "#b26a00",
    success: "#1b7a4a",
    findBg: "#ffe88a",
    findText: "#382905",
    findCurrentBg: "#ff9f42",
    findCurrentText: "#301702",
  },
  {
    id: "sepia",
    name: "Warm Sepia",
    title: "暖纸",
    dark: false,
    paper: "#f7efdf",
    ink: "#42362c",
    accent: "#894920",
    code: "#813d23",
    keyword: "#6e3e8a",
    string: "#2f663e",
    danger: "#b22d26",
    warning: "#9a5d00",
    success: "#286b3f",
    findBg: "#f6d87b",
    findText: "#362506",
    findCurrentBg: "#e88b34",
    findCurrentText: "#281303",
  },
  {
    id: "graphite",
    name: "Graphite",
    title: "静谧深灰",
    dark: true,
    paper: "#222428",
    ink: "#e2e4e9",
    accent: "#9cbfff",
    code: "#f2a7b8",
    keyword: "#c7a6f7",
    string: "#82d9b4",
    danger: "#ff7b82",
    warning: "#f5b951",
    success: "#5dd89f",
    findBg: "#5d4914",
    findText: "#fff3c4",
    findCurrentBg: "#c96215",
    findCurrentText: "#ffffff",
  },
  {
    id: "midnight",
    name: "Midnight OLED",
    title: "午夜纯黑",
    dark: true,
    paper: "#000000",
    ink: "#e4e4e7",
    accent: "#7bdccb",
    code: "#ff9eb2",
    keyword: "#cfa8ff",
    string: "#7be0bd",
    danger: "#ff7b82",
    warning: "#f5b951",
    success: "#5dd89f",
    findBg: "#54410e",
    findText: "#fff0b8",
    findCurrentBg: "#bf5b10",
    findCurrentText: "#ffffff",
  },
  {
    id: "mist",
    name: "Nordic Mist",
    title: "北欧冷雾",
    dark: false,
    paper: "#e8eff2",
    ink: "#263942",
    accent: "#275f72",
    code: "#8f3f52",
    keyword: "#5f4799",
    string: "#196352",
    danger: "#b82d38",
    warning: "#9c6200",
    success: "#1c7352",
    findBg: "#f9e384",
    findText: "#2f2506",
    findCurrentBg: "#f0963b",
    findCurrentText: "#281303",
  },
  {
    id: "neon",
    name: "Cyber Neon",
    title: "赛博霓虹",
    dark: true,
    paper: "#101325",
    ink: "#e5ebff",
    accent: "#48f5ef",
    code: "#ff8fd8",
    keyword: "#b79bff",
    string: "#5cf2c8",
    danger: "#ff6b8b",
    warning: "#ffc15e",
    success: "#55e6a5",
    findBg: "#5c4316",
    findText: "#fff1c2",
    findCurrentBg: "#d4601b",
    findCurrentText: "#ffffff",
    effect: "neon",
  },
  {
    id: "aurora",
    name: "Aurora Glass",
    title: "极光流体",
    dark: true,
    paper: "#152433",
    ink: "#ecf7fa",
    accent: "#83ead8",
    code: "#ffb1c4",
    keyword: "#cbb2ff",
    string: "#88ecd4",
    danger: "#ff808a",
    warning: "#f6c160",
    success: "#68e1ad",
    findBg: "#5c4918",
    findText: "#fff3c9",
    findCurrentBg: "#c96215",
    findCurrentText: "#ffffff",
    effect: "aurora",
  },
  {
    id: "space",
    name: "Deep Space",
    title: "深空星轨",
    dark: true,
    paper: "#0c1122",
    ink: "#e4eafd",
    accent: "#8ab4ff",
    code: "#f7a4be",
    keyword: "#d2a8ff",
    string: "#7ee0c6",
    danger: "#ff7d8a",
    warning: "#f5bd5b",
    success: "#60dca3",
    findBg: "#574415",
    findText: "#fff0bf",
    findCurrentBg: "#c86014",
    findCurrentText: "#ffffff",
    effect: "space",
  },
  {
    id: "crt",
    name: "Retro CRT",
    title: "复古终端",
    dark: true,
    paper: "#0a1710",
    ink: "#c3f2cf",
    accent: "#ffd080",
    code: "#ffd080",
    keyword: "#7effa1",
    string: "#88f0d8",
    danger: "#ff7b72",
    warning: "#ffd080",
    success: "#68f09c",
    findBg: "#3b4f18",
    findText: "#e8ffd6",
    findCurrentBg: "#b87a14",
    findCurrentText: "#08140d",
    effect: "crt",
  },
  {
    id: "sakura",
    name: "Sakura Drift",
    title: "落樱光斑",
    dark: false,
    paper: "#fff6f7",
    ink: "#48323e",
    accent: "#a1315f",
    code: "#9c3450",
    keyword: "#733f99",
    string: "#1f6650",
    danger: "#c2273a",
    warning: "#a86200",
    success: "#1e754b",
    findBg: "#ffe78c",
    findText: "#3a2906",
    findCurrentBg: "#f5943c",
    findCurrentText: "#2c1403",
    effect: "sakura",
  },
];
export const themeById = (id: string) => themes.find((t) => t.id === id) ?? themes[0];
export type Intensity = "full" | "light" | "off";
export interface Preferences {
  chartStyle: ChartStyle;
  theme: string;
  mode: "manual" | "system" | "light" | "dark";
  light: string;
  dark: string;
  favorite: string;
  spectacle: string;
  intensity: Intensity;
  motion: "full" | "light";
  font: number;
  fontFamily: FontFamily;
  customFont: string;
  remoteImages: boolean;
  showLineNumbers: boolean;
  width: number;
  leading: number;
  paragraph: number;
  jk: boolean;
  tray: boolean;
  shortcut: string;
  registered: boolean;
  trayAvailable: boolean;
}
export const defaults: Preferences = {
  chartStyle: "soft",
  theme: "white",
  mode: "manual",
  light: "white",
  dark: "graphite",
  favorite: "white",
  spectacle: "aurora",
  intensity: "full",
  motion: "full",
  font: 17,
  fontFamily: "sans",
  customFont: "",
  remoteImages: false,
  showLineNumbers: true,
  width: 760,
  leading: 1.76,
  paragraph: 0.92,
  jk: false,
  tray: false,
  shortcut: "Alt+Shift+KeyM",
  registered: true,
  trayAvailable: true,
};
export function readingFontStack(family: FontFamily, custom: string, themeId?: string) {
  const cleaned = custom.replace(/["'`;{}]/g, "").trim();
  const base =
    family === "serif"
      ? '"New York", "Iowan Old Style", Georgia, "Songti SC", "Noto Serif CJK SC", "SimSun", serif'
      : family === "mono" || (family === "sans" && !cleaned && themeId === "crt")
        ? "var(--mono)"
        : '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  return cleaned ? `"${cleaned}", ${base}` : base;
}
export function currentTheme(p: Preferences, systemDark: boolean) {
  const mode = p.mode === "system" ? (systemDark ? "dark" : "light") : p.mode;
  return themeById(mode === "light" ? p.light : mode === "dark" ? p.dark : p.theme);
}
export function chooseTheme(theme: Theme): Partial<Preferences> {
  return { theme: theme.id, mode: "manual", [theme.dark ? "dark" : "light"]: theme.id };
}
export function applyColors(theme: Theme, size: number) {
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.dark ? "dark" : "light";
  for (const key of [
    "paper",
    "ink",
    "accent",
    "code",
    "keyword",
    "string",
    "danger",
    "warning",
    "success",
  ] as const)
    root.style.setProperty("--" + key, theme[key]);
  root.style.setProperty("--find-bg", theme.findBg);
  root.style.setProperty("--find-text", theme.findText);
  root.style.setProperty("--find-current-bg", theme.findCurrentBg);
  root.style.setProperty("--find-current-text", theme.findCurrentText);
  root.style.setProperty("--size", Math.min(36, Math.max(12, size)) + "px");
}
