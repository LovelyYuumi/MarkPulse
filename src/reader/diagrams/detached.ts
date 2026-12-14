import { mount } from "svelte";
import { invoke } from "@tauri-apps/api/core";
import { applyColors, themeById, type ChartStyle } from "../../themes/catalog";
import { win, mac } from "../../bridge/native";
import { attachTips } from "../../app/tips";
import { draw } from "./drawing";
import Viewer from "./Viewer.svelte";

export async function detached(target: HTMLElement) {
  try {
    const { source, title, theme, style } = await invoke<{
      source: string;
      title: string;
      theme: string;
      style: ChartStyle;
    }>("take_diagram");
    const options = { theme: themeById(theme), style };
    applyColors(options.theme, 17);
    attachTips(mac, []);
    const drawing = await draw(source, options);
    const graph = { key: 0, title, source, options, drawing };
    mount(Viewer, {
      target,
      props: {
        media: { graph, title, width: drawing.width, height: drawing.height },
        standalone: true,
        close: () => void win.close(),
      },
    });
    await win.setTitle(title + " — MarkPulse · 图表快照");
  } catch (e) {
    target.textContent = "图表快照无法打开 · " + String(e).slice(0, 100);
  }
}
