export type ChartStyle = "soft" | "technical" | "original";
export interface Theme {
  id: string;
  name: string;
  title: string;
  dark: boolean;
  paper: string;
  ink: string;
  accent: string;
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
  },
  {
    id: "sepia",
    name: "Warm Sepia",
    title: "暖纸",
    dark: false,
    paper: "#f7efdf",
    ink: "#42362c",
    accent: "#894920",
  },
  {
    id: "graphite",
    name: "Graphite",
    title: "静谧深灰",
    dark: true,
    paper: "#222428",
    ink: "#e2e4e9",
    accent: "#9cbfff",
  },
  {
    id: "midnight",
    name: "Midnight OLED",
    title: "午夜纯黑",
    dark: true,
    paper: "#000000",
    ink: "#e4e4e7",
    accent: "#7bdccb",
  },
  {
    id: "mist",
    name: "Nordic Mist",
    title: "北欧冷雾",
    dark: false,
    paper: "#e8eff2",
    ink: "#263942",
    accent: "#275f72",
  },
  {
    id: "neon",
    name: "Cyber Neon",
    title: "赛博霓虹",
    dark: true,
    paper: "#101325",
    ink: "#e5ebff",
    accent: "#48f5ef",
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
    effect: "aurora",
  },
  {
    id: "space",
    name: "Deep Space",
    title: "深空星轨",
    dark: true,
    paper: "#0c1122",
    ink: "#e4eafd",
    accent: "#b5b4ff",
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
  width: 760,
  leading: 1.76,
  paragraph: 0.92,
  jk: false,
  tray: false,
  shortcut: "Alt+Shift+KeyM",
  registered: true,
  trayAvailable: true,
};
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
  for (const key of ["paper", "ink", "accent"] as const)
    root.style.setProperty("--" + key, theme[key]);
  root.style.setProperty("--size", Math.min(36, Math.max(12, size)) + "px");
  root.style.setProperty(
    "--code",
    theme.dark ? "#ffaabc" : theme.id === "sepia" ? "#813d23" : "#994355",
  );
  root.style.setProperty("--keyword", theme.dark ? "#d5aaff" : "#7840a8");
  root.style.setProperty("--string", theme.dark ? "#81deba" : "#14644d");
}
