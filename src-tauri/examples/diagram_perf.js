window.addEventListener("DOMContentLoaded", async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const get = (s) => document.querySelector(s);
  const all = (s) => Array.from(document.querySelectorAll(s));
  const frame = () => new Promise(requestAnimationFrame);
  const now = () => performance.now();
  const until = async (f, label) => {
    const start = now();
    for (;;) {
      const el = f();
      if (el) return el;
      if (now() - start > 14000)
        throw Error(label + " " + (get(".issue,.message,.notice")?.textContent ?? ""));
      await frame();
    }
  };
  const summary = (values) => {
    const arr = values.sort((a, b) => a - b);
    return {
      n: arr.length,
      p95: Math.round(arr[Math.ceil(arr.length * 0.95) - 1]),
      max: Math.round(arr.at(-1)),
    };
  };
  const out = {};
  try {
    const reader = await until(() => get(".reader"), "reader");
    await until(() => get(".chart-open img"), "first");
    const hosts = all("[data-chart-line]");
    const run = async (f) => {
      let live = true;
      const a = [];
      let last = now();
      const sample = () => {
        if (!live) return;
        const t = now();
        a.push(t - last);
        last = t;
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      await f();
      await frame();
      live = false;
      return summary(a);
    };
    if (hosts.length !== 36) throw Error("expected 36 charts");
    const start = now();
    out.scroll = await run(async () => {
      for (const [i, host] of hosts.entries()) {
        host.scrollIntoView({ block: "center" });
        await until(() => host.querySelector(".chart-open img"), "chart" + i);
        const img = host.querySelector("img");
        await img.decode();
        const text = new DOMParser()
          .parseFromString(decodeURIComponent(img.src.split(",")[1]), "image/svg+xml")
          .querySelector("g.node")?.textContent;
        if (text?.replace(/\s/g, "") !== "起点" + i) throw Error("unexpected chart " + i);
        await frame();
      }
    });
    out.scrollTime = Math.round(now() - start);
    const last = hosts.at(-1),
      img = last.querySelector(".chart-open img"),
      before = img.src,
      top = reader.scrollTop;
    const urls = hosts.map((h) => h.querySelector(".chart-open img")?.src);
    const t = now();
    out.theme = await run(async () => {
      await invoke("update_preferences", {
        patch: { theme: "graphite", chartStyle: "soft", intensity: "off" },
      });
      await until(() => last.querySelector(".chart-open img")?.src !== before, "theme");
      out.visibleMs = Math.round(now() - t);
      await new Promise((r) => setTimeout(r, 350));
    });
    out.refreshed = hosts.filter(
      (h, i) => h.querySelector(".chart-open img")?.src !== urls[i],
    ).length;
    out.shift = Math.abs(reader.scrollTop - top);
    if (out.refreshed === hosts.length || out.shift > 2) throw Error("viewport refresh regression");
    const dark = last.querySelector("img").src;
    reader.scrollTop = 0;
    await until(() => hosts[0].querySelector("img")?.src !== urls[0], "revisit");
    const bg = (url) =>
      new DOMParser()
        .parseFromString(decodeURIComponent(url.split(",")[1]), "image/svg+xml")
        .querySelector("linearGradient stop")
        ?.getAttribute("stop-color");
    if (!bg(dark) || bg(hosts[0].querySelector("img").src) !== bg(dark)) throw Error("stale theme");
    hosts[0].querySelector(".chart-open").click();
    const larger = await until(() => get('.media-viewer [aria-label="放大"]'), "viewer"),
      smaller = get('.media-viewer [aria-label="缩小"]');
    out.zoom = await run(async () => {
      for (let i = 0; i < 60; i++) {
        (i % 8 < 4 ? larger : smaller).click();
        await frame();
      }
    });
    get('[aria-label="关闭查看器"]').click();
    await frame();
    get('[aria-label="双栏分屏"]').click();
    const editor = await until(() => get(".cm-content"), "editor");
    editor.focus();
    await frame();
    const samples = [];
    for (let i = 0; i < 45; i++) {
      const t = now();
      if (!document.execCommand("insertText", false, "X")) throw Error("edit");
      await frame();
      samples.push(now() - t);
    }
    out.edit = summary(samples);
    const end = now();
    await until(() => get(".split .paper")?.textContent.includes("X".repeat(45)), "preview");
    out.split = Math.round(now() - end);
    await until(() => get(".split .chart-open img"), "chart in split");
    out.charts = all("[data-chart-line]").length;
    if (out.charts !== 36) throw Error("missing charts");
  } catch (e) {
    out.error = String(e);
  }
  await invoke("measured", { data: out });
});
