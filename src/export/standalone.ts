import { invoke } from "@tauri-apps/api/core";
import { documentFormat } from "../documents/format";
import { uniqueSlug } from "../documents/navigation";
import { render } from "../reader/render";
import { rows } from "../reader/csv";
import { themeById, type ChartStyle, type Theme } from "../themes/catalog";
import typography from "../themes/typography.css?inline";
import print from "./print.css?inline";

interface Snapshot {
  key: number;
  path: string | null;
  text: string;
  name: string;
  theme: Theme;
  chartStyle?: ChartStyle;
  font: number;
  format?: "html" | "pdf";
}
async function inlineMath() {
  const { default: css } = await import("katex/dist/katex.min.css?raw");
  const fonts = import.meta.glob<string>("/node_modules/katex/dist/fonts/*.woff2", {
    query: "?inline",
    import: "default",
  });
  const urls = new Map(
    await Promise.all(
      Object.entries(fonts).map(
        async ([path, load]) => [path.split("/").pop(), await load()] as const,
      ),
    ),
  );
  return css.replace(/src:url\(fonts\/([\w-]+\.woff2)\)[^}]+/g, (_, name) => {
    const url = urls.get(name);
    if (!url?.startsWith("data:")) throw Error("数学字体未能内嵌");
    return "src:url(" + url + ') format("woff2")';
  });
}

async function embed(img: HTMLImageElement, key: number) {
  const relative = decodeURIComponent(img.dataset.path!);
  const data = await invoke<ArrayBuffer>("image_bytes", { key, relative });
  const b = new Uint8Array(data);
  const mime =
    b[0] === 137
      ? "png"
      : b[0] === 255
        ? "jpeg"
        : b[0] === 71
          ? "gif"
          : b[0] === 82
            ? "webp"
            : "avif";
  img.removeAttribute("data-path");
  img.removeAttribute("decoding");
  const blob = /\.svg$/i.test(relative)
    ? await (await import("../reader/diagrams/vector")).localSvg(data)
    : new Blob([data], { type: "image/" + mime });
  img.src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  await img.decode();
}

function populate(root: HTMLElement, { path, text }: Snapshot) {
  const { kind, language } = documentFormat(path);
  if (kind === "markdown") {
    root.innerHTML = render(text);
    return;
  }
  if (kind === "csv") {
    const table = document.createElement("table");
    const head = table.createTHead(),
      body = table.createTBody();
    rows(text, path?.toLowerCase().endsWith(".tsv") ? "\t" : ",").forEach(({ cells }, i) => {
      const row = document.createElement("tr");
      for (const value of cells) {
        const cell = document.createElement(i ? "td" : "th");
        cell.textContent = value;
        row.append(cell);
      }
      (i ? body : head).append(row);
    });
    root.append(table);
    return;
  }
  const pre = document.createElement("pre"),
    code = document.createElement("code");
  pre.className = "plain";
  code.textContent = text;
  code.dataset.language = language;
  pre.append(code);
  root.append(pre);
}

export async function standalone(snapshot: Snapshot) {
  const root = document.createElement("article");
  root.className = "paper";
  root.style.cssText =
    "position:fixed;left:-12000px;top:0;width:760px;visibility:hidden;pointer-events:none";
  root.inert = true;
  populate(root, snapshot);
  document.body.append(root);
  try {
    const issues: string[] = [];
    function warn(node: Element, description: string) {
      const line = node.closest<HTMLElement>("[data-source-line]")?.dataset.sourceLine;
      issues.push((line ? "第 " + line + " 行 · " : "") + description.slice(0, 72));
    }
    root.querySelectorAll(".image-fallback").forEach((n) => warn(n, "外部图片"));
    if (snapshot.format === "pdf") root.querySelector("details.yaml")?.setAttribute("open", "");
    let math = "";
    for (const img of root.querySelectorAll<HTMLImageElement>("img[data-path]")) {
      try {
        await embed(img, snapshot.key);
      } catch {
        warn(img, img.alt);
        img.replaceWith(document.createTextNode(img.alt + "（图片未加载）"));
      }
    }
    const formulas = root.querySelectorAll<HTMLElement>(".formula");
    if (formulas.length) {
      const { typeset } = await import("../reader/enrich");
      math = await inlineMath();
      for (const formula of formulas) {
        await typeset(formula);
        if (formula.querySelector(".katex-error")) warn(formula, "数学公式");
      }
    }
    for (const code of root.querySelectorAll<HTMLElement>("code[data-language]")) {
      const lang = code.dataset.language!.toLowerCase();
      if (lang === "mermaid") {
        try {
          const { draw } = await import("../reader/diagrams/drawing");
          const drawing = await draw(code.textContent ?? "", {
            theme: snapshot.format === "pdf" ? themeById("white") : snapshot.theme,
            style: snapshot.chartStyle ?? "soft",
          });
          const img = new Image();
          img.src = drawing.url;
          img.alt = "Mermaid 图表";
          img.className = "diagram";
          img.style.background = drawing.paper;
          await img.decode();
          code.closest(".fence")!.replaceWith(img);
        } catch {
          warn(code, "Mermaid 图表");
        }
      } else if (lang !== "text" && (code.textContent?.length ?? 0) < 256000) {
        const { colorize } = await import("../reader/highlight");
        await colorize(code);
      }
    }
    root
      .querySelectorAll("button,pre[hidden],span[data-source-line]:empty")
      .forEach((n) => n.remove());
    const sections = new Map<string, string>();
    const seen = new Map<string, number>();
    root.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach((node, i) => {
      node.id = "section-" + i;
      const slug = "#" + encodeURI(uniqueSlug(node.textContent ?? "", seen));
      if (!sections.has(slug)) sections.set(slug, "#" + node.id);
    });
    root.querySelectorAll("a[href]").forEach((link) => {
      const href = link.getAttribute("href")!;
      if (!/^(#|https?:\/\/|mailto:)/i.test(href)) link.removeAttribute("href");
      else if (sections.has(href)) link.setAttribute("href", sections.get(href)!);
    });
    const { theme, font, name } = snapshot;
    const title = document.createElement("title");
    title.textContent = name;
    const tokens = `:root{color-scheme:${theme.dark ? "dark" : "light"};--ink:${theme.ink};--paper:${theme.paper};--accent:${theme.accent};--size:${font}px;--code:${theme.code};--keyword:${theme.keyword};--string:${theme.string};--danger:${theme.danger};--warning:${theme.warning};--success:${theme.success}}`;
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">${title.outerHTML}<style>${tokens}${typography}${math}${print}</style></head><body><article class="paper">${root.innerHTML}</article></body></html>`;
    return { html, warnings: issues.length, issues: issues.slice(0, 6).join("\n") };
  } finally {
    root.remove();
  }
}
