window.addEventListener("DOMContentLoaded", async () => {
  const frame = () => new Promise(requestAnimationFrame);
  const ready = async (selector) => {
    for (let i = 0; i < 300; i++) {
      const el = document.querySelector(selector);
      if (el) return el;
      await frame();
    }
    throw Error("Missing " + selector);
  };
  const send = (data) => window.__TAURI_INTERNALS__.invoke("measured", { data });
  try {
    const title = await ready(".reader h1");
    await frame();
    const firstPaint = Math.round(performance.now());
    if (!title.textContent.includes("Stress")) return send({ firstPaint });
    const target = document.querySelector(".reader");
    const times = [];
    for (let i = 0; i < 100; i++) {
      target.scrollTop += 240;
      times.push(await frame());
    }
    const fps = Math.round(99000 / (times.at(-1) - times[0]));
    document.querySelector('[aria-label="源码"]').click();
    const editor = await ready(".cm-content");
    editor.focus();
    await frame();
    const samples = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      if (!document.execCommand("insertText", false, "X")) throw Error("Could not insert text");
      await frame();
      samples.push(performance.now() - start);
    }
    if (!editor.textContent.includes("XXXXXXXXXX")) throw Error("Missing edits");
    const editP95 = Math.round(samples.sort((a, b) => a - b)[37]);
    document.querySelector('[aria-label="双栏分屏"]').click();
    await ready(".split .paper");
    document.querySelector(".cm-content").focus();
    if (!document.execCommand("insertText", false, "benchmark"))
      throw Error("Could not edit split");
    const start = performance.now();
    while (!document.querySelector(".split .paper")?.textContent.includes("benchmark")) {
      if (performance.now() - start > 5000) throw Error("Preview did not update");
      await frame();
    }
    send({ firstPaint, fps, editP95, preview: Math.round(performance.now() - start) });
  } catch (e) {
    send({ error: String(e) });
  }
});
