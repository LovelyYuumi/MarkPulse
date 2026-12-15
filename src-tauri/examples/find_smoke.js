window.addEventListener("DOMContentLoaded", async () => {
  const send = (data) => window.__TAURI_INTERNALS__.invoke("measured", { data });
  const get = (selector) => document.querySelector(selector);
  const click = (label) => get('[aria-label="' + label + '"]').click();
  async function check(test, reason) {
    for (let i = 0; i < 240; i++) {
      await new Promise(requestAnimationFrame);
      if (test()) return;
    }
    throw Error(reason);
  }
  function readerMarks() {
    const current = CSS.highlights?.get("mp-current");
    if (!current)
      return (
        get(".find-overlay .find-current") &&
        document.querySelectorAll(".find-overlay span").length === 3
      );
    const range = [...current][0];
    return (
      CSS.highlights.get("mp-find")?.size === 2 &&
      range.toString() === "关键词" &&
      range.startContainer.parentElement.closest("strong") &&
      range.getBoundingClientRect().width > 0
    );
  }
  try {
    await check(() => get(".reader strong"), "Missing search fixture");
    for (const mode of ["阅读", "源码", "双栏分屏"]) {
      if (mode !== "阅读") {
        click(mode);
        await check(
          () => get(".cm-content") && (mode !== "双栏分屏" || get(".split .reader strong")),
          mode,
        );
      }
      get(".quick-find").click();
      await check(() => get(".findbar input"), "Find bar");
      const field = get(".findbar input");
      field.value = "关键词";
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
      await check(
        () =>
          get(".findbar small").textContent.includes("1 / 3") && document.activeElement === field,
        "Initial match and focus",
      );
      field.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await check(() => get(".findbar small").textContent.includes("2 / 3"), "Next match");
      if (mode !== "源码") await check(readerMarks, "Preview highlights in " + mode);
      if (mode !== "阅读")
        await check(
          () =>
            document.querySelectorAll(".cm-editor .find-hit").length === 3 &&
            get(".cm-editor .find-current")?.textContent === "关键词",
          "Source marks",
        );
      click("关闭查找");
      await check(
        () =>
          !get(".findbar,.find-overlay,.cm-editor .find-hit") &&
          !CSS.highlights?.has("mp-current") &&
          !CSS.highlights?.has("mp-find"),
        "Stale marks",
      );
    }
    await send({ find: "read, source, split, cleanup" });
  } catch (error) {
    await send({ error: String(error) });
  }
});
