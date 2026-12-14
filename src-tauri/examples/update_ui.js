window.addEventListener("DOMContentLoaded", async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const frame = () => new Promise(requestAnimationFrame);
  const get = (s) => document.querySelector(s);
  const button = (text) =>
    Array.from(document.querySelectorAll("dialog[open] button")).find(
      (b) => b.textContent.trim() === text,
    );
  async function wait(f, label) {
    for (let i = 0; i < 270; i++) {
      const el = f();
      if (el) return el;
      await frame();
    }
    throw Error(
      "Missing " +
        label +
        " (" +
        (get('dialog[open] [role="status"]')?.textContent ?? "no status") +
        ")",
    );
  }
  const click = async (text) => {
    (await wait(() => button(text), text)).click();
    await frame();
  };
  try {
    await wait(() => get(".reader h1"), "document");
    await new Promise((r) => setTimeout(r, 600));
    if (!(await invoke("guard"))) throw Error("Two clean windows rejected");
    await wait(() => !document.body.inert, "unlock");
    await invoke("simulate", { phase: "available" });
    await click("下载更新");
    await wait(() => get('progress[aria-label="更新下载进度"]')?.value === 50, "progress");
    await click("取消下载");
    await click("下载更新");
    await wait(() => button("取消下载"), "second download");
    await invoke("simulate", { phase: "failed" });
    await click("重试下载");
    await wait(() => button("取消下载"), "retry started");
    await invoke("simulate", { phase: "ready" });
    await wait(() => button("退出时安装"), "download finished");
    await new Promise((r) => setTimeout(r, 500));
    await click("退出时安装");
    await click("取消退出时安装");
    await wait(() => button("立即重启更新"), "restart");
    get('[aria-label="关闭版本更新"]').click();
    await frame();
    get('[aria-label="源码"]').click();
    const editor = await wait(() => get(".cm-content"), "editor");
    editor.focus();
    await frame();
    if (!document.execCommand("insertText", false, "draft")) throw Error("edit");
    await frame();
    if (await invoke("guard")) throw Error("Allowed unsaved edits");
    await wait(() => !document.body.inert && editor.textContent.includes("draft"), "draft content");
    await invoke("finish", { error: "" });
  } catch (e) {
    await invoke("finish", { error: String(e) });
  }
});
