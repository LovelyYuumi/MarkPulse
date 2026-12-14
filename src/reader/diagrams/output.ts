import { invoke } from "@tauri-apps/api/core";
import { mac } from "../../bridge/native";
import { forExport, png, type Background, type Graph } from "./drawing";

function encoded(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export async function output(
  graph: Graph,
  action: "copy" | "svgCode" | "png" | "svg",
  factor: number,
  background: Background,
) {
  const ready = forExport(graph, background);
  if (action === "copy") {
    const image = ready.then((chart) => png(chart, factor));
    if (mac) await invoke("copy_diagram", { data: await encoded(await image) });
    else await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
    return "已复制图片 · " + factor + "×";
  }
  if (action === "svgCode") {
    if (mac && typeof ClipboardItem !== "undefined")
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": ready.then((d) => new Blob([d.svg], { type: "text/plain" })),
        }),
      ]);
    else await navigator.clipboard.writeText((await ready).svg);
    return "已复制 SVG 代码";
  }
  const chart = await ready;
  const data = action === "png" ? await encoded(await png(chart, factor)) : chart.svg;
  const saved = await invoke<string | null>("export_diagram", {
    key: graph.key,
    format: action,
    data,
  });
  return saved ? "已保存 " + action.toUpperCase() : "";
}
