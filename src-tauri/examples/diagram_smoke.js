window.addEventListener("DOMContentLoaded", async () => {
  const send = (data) => window.__TAURI_INTERNALS__.invoke("measured", { data });
  const frame = () => new Promise(requestAnimationFrame);
  const get = (s) => document.querySelector(s);
  const expect = (v, why) => {
    if (!v) throw Error(why);
  };
  async function ready(selector) {
    for (let i = 0; i < 420; i++) {
      const el = get(selector);
      if (el) return el;
      await frame();
    }
    throw Error("Missing " + selector + " " + (get(".issue,.notice,.message")?.textContent ?? ""));
  }
  const click = async (selector) => {
    (await ready(selector)).click();
    await frame();
  };
  try {
    const first = await ready('[data-chart-line="5"] .chart-open img');
    await first.decode();
    const svg = decodeURIComponent(first.src.split(",")[1]);
    expect(svg.includes("north-station.atlas.example.org"), "Unexpected split in domain label");
    const sequence = await ready('[data-chart-line="21"] .chart-open img');
    const sequenceSvg = decodeURIComponent(sequence.src.split(",")[1]);
    expect(
      sequenceSvg.includes("旅客") && sequenceSvg.includes("查询班次"),
      "Missing sequence actor",
    );
    const hits = document.querySelectorAll('[data-chart-line="5"] .chart-open rect');
    expect(hits.length >= 7, "Flowchart hit targets");
    hits[0].dispatchEvent(new PointerEvent("pointerenter"));
    await frame();
    expect(get(".chart-open .targets path"), "No highlighted link");
    await click(".chart-toolbar .switcher button:last-child");
    expect(get(".chart-block pre").textContent.includes("flowchart TD"), "Source");
    await click(".chart-toolbar .switcher button:first-child");
    await click('[aria-label="折叠图表"]');
    expect(get(".chart-block.collapsed"), "Collapse");
    await click('[aria-label="展开图表"]');
    await click(".chart-open");
    await click('.media-viewer [aria-label="原始大小"]');
    await click('.media-viewer [aria-label="放大"]');
    expect(get(".media-viewer .percent").textContent === "125%", "Viewer zoom");
    await click('.media-viewer [aria-label="放大"]');
    await ready(".minimap");
    await click('.media-viewer [aria-label="查找图中节点"]');
    const search = await ready(".lookup input");
    search.value = "码头";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await frame();
    expect(get(".lookup span").textContent.includes("1 / 1"), "Node lookup");
    await click('[aria-label="关闭查看器"]');
    await click('[aria-label="更多图表操作"]');
    await click(".output-dialog[open] .commands button:nth-child(4)");
    await ready(".reply");
    expect(get(".reply").textContent.includes("PNG"), "PNG conversion");
    await click('[aria-label="更多图表操作"]');
    await click(".output-dialog[open] .commands button:nth-child(5)");
    for (let i = 0; i < 120 && !get(".reply")?.textContent.includes("SVG"); i++) await frame();
    expect(get(".reply")?.textContent.includes("SVG"), "SVG serialization");
    if (/Mac/.test(navigator.platform)) {
      await click(".chart-tools .copy");
      for (let i = 0; i < 120 && !get(".reply")?.textContent.includes("已复制图片"); i++)
        await frame();
      expect(get(".reply")?.textContent.includes("已复制图片"), "Pasteboard roundtrip");
    }
    for (const [theme, chartStyle, radius] of [
      ["graphite", "technical", 2],
      ["sepia", "original", 0],
      ["white", "soft", 11],
    ]) {
      const prior = get(".chart-open img").src;
      await window.__TAURI_INTERNALS__.invoke("update_preferences", {
        patch: { theme, chartStyle },
      });
      for (let i = 0; i < 240 && get(".chart-open img")?.src === prior; i++) await frame();
      const img = get(".chart-open img");
      expect(img.src !== prior, "Theme refresh " + theme);
      const parsed = new DOMParser().parseFromString(
        decodeURIComponent(img.src.split(",")[1]),
        "image/svg+xml",
      );
      expect(
        Number(parsed.querySelector("g.node rect").getAttribute("rx")) === radius,
        "Style " + chartStyle,
      );
    }
    await click('[aria-label="大纲"]');
    await click('aside .sidebar-tabs button[role="tab"]:nth-child(3)');
    expect(document.querySelectorAll("aside .outline-list button.toc-item").length === 4, "Diagram index");
    await click('[aria-label="关闭大纲"]');
    const reader = get(".reader");
    reader.scrollTop = reader.scrollHeight;
    const err = await ready(".chart-block .issue");
    expect(
      err.textContent.includes("第 ") && err.textContent.includes("定位源码"),
      "Error location",
    );
    await ready(".katex");
    await click(".formula");
    await ready(".media-viewer .katex");
    await click('[aria-label="关闭查看器"]');
    await click("img[data-path][src]");
    await ready(".media-viewer .stage img");
    await click('[aria-label="关闭查看器"]');
    await click('img[data-path="mark.png"][src]');
    await ready(".media-viewer .stage img");
    await click('[aria-label="关闭查看器"]');
    reader.scrollTop = 0;
    await click('[aria-label="更多图表操作"]');
    await click(".output-dialog[open] .commands button:last-child");
    let opened = false;
    for (let i = 0; i < 140 && !opened; i++) {
      opened = await window.__TAURI_INTERNALS__.invoke("chart_ready");
      if (!opened) await new Promise((resolve) => setTimeout(resolve, 40));
    }
    expect(opened, "Diagram window did not finish rendering");
    await click('[aria-label="编辑此图"]');
    await ready(".cm-activeLine");
    expect(get(".cm-activeLine").textContent.includes("flowchart"), "Caret did not reach chart");
    send({ diagram: true });
  } catch (e) {
    send({ error: String(e), details: get(".message,.notice")?.textContent });
  }
});
