// @vitest-environment jsdom
import { describe, it, beforeEach, afterEach, expect, vi } from "vitest";
import { mount, unmount, tick } from "svelte";
import App from "../src/app/App.svelte";
import { Tab } from "../src/documents/tab.svelte";
import { inspectDisk } from "../src/documents/external";
import { replaceDocument } from "../src/editor/editor";
import { undoDepth } from "@codemirror/commands";

const native = vi.hoisted(() => ({
  invoke: vi.fn(),
  message: vi.fn(),
  listeners: new Map<string, (event: unknown) => void>(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ setTitle: async () => {} }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: unknown) => void) => {
    native.listeners.set(name, handler);
    return () => native.listeners.delete(name);
  },
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ message: native.message }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
const key = (code: string, key: string, other: KeyboardEventInit = {}) =>
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      code,
      bubbles: true,
      ctrlKey: true,
      cancelable: true,
      ...other,
    }),
  );
const click = (name: string) =>
  document.querySelector<HTMLButtonElement>('button[aria-label="' + name + '"]')!.click();
const root = () => document.documentElement;
let app: ReturnType<typeof mount> | undefined;
function launch(path: string, text: string) {
  let pending = true;
  native.invoke.mockImplementation(async (cmd, args) => {
    if (cmd === "mail" && pending) {
      pending = false;
      return [{ type: "open", id: 1, file: { path, text } }];
    }
    if (cmd === "mail") return [];
    if (cmd === "update_preferences") return args.patch;
    if (cmd === "preferences") return {};
  });
  app = mount(App, { target: document.body });
  return vi.waitFor(() => expect(document.querySelector(".document")).toBeTruthy());
}
beforeEach(() => {
  native.invoke.mockReset();
  native.message.mockReset();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(document, "fonts", {
    value: { ready: Promise.resolve() },
    configurable: true,
  });
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(async () => {
  if (app) await unmount(app);
  app = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("desktop UI with simulated IPC", () => {
  it("renders CSV as cells, switches to split and exits back to reading", async () => {
    await launch("demo.csv", 'a,b\nc,"foo,bar"');
    expect(document.querySelector("tbody td:last-child")?.textContent).toBe("foo,bar");
    click("双栏分屏");
    await vi.waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
    expect(document.querySelector(".split table")).toBeTruthy();
    click("双栏分屏");
    await tick();
    expect(document.querySelector(".cm-editor")).toBeNull();
  });
  it("supports live preview, cancellation, keyboard navigation and applying a theme", async () => {
    await launch("test.md", "# Alpha");
    expect(root().dataset.theme).toBe("white");
    click("主题画廊");
    await tick();
    expect(document.querySelectorAll(".sample")).toHaveLength(10);
    key("ArrowDown", "ArrowDown", { ctrlKey: false });
    await tick();
    expect(root().dataset.theme).toBe("neon");
    key("Escape", "Escape", { ctrlKey: false });
    await tick();
    expect(root().dataset.theme).toBe("white");
    expect(document.querySelector(".atmosphere")).toBeNull();
    click("主题画廊");
    await tick();
    key("ArrowRight", "ArrowRight", { ctrlKey: false });
    await tick();
    key("Enter", "Enter", { ctrlKey: false });
    await vi.waitFor(() => expect(root().dataset.theme).toBe("sepia"));
  });
  it("formats JSON in one undoable operation and edits comments", async () => {
    const tab = new Tab(1, { text: "{}", path: "a.jsonc" });
    replaceDocument(tab, "{\n  // note\n}");
    expect(undoDepth(tab.editor!)).toBe(1);
    expect(tab.dirty).toBe(true);
    await launch("test.jsonc", '{"a":1,"b":[2,3]}');
    await vi.waitFor(() => expect(document.querySelector(".json-bar")).toBeTruthy());
    click("折叠或展开");
    await tick();
    expect(document.querySelector("pre")?.textContent).toContain("2 项");
    document.querySelector<HTMLButtonElement>(".json-bar button:last-child")!.click();
    await vi.waitFor(() => expect(document.querySelectorAll(".cm-line").length).toBeGreaterThan(1));
  });
  it("keeps local edits on external changes and ignores stale reads", async () => {
    const tab = new Tab(1, { path: "doc.txt", text: "one" });
    native.invoke.mockResolvedValueOnce({ text: "two", version: "b" }).mockResolvedValueOnce(null);
    await inspectDisk(tab);
    expect(tab.text).toBe("two");
    expect(tab.dirty).toBe(false);
    tab.text = "mine";
    native.invoke.mockResolvedValueOnce({ text: "theirs", version: "c" });
    await inspectDisk(tab);
    expect(tab.conflict?.version).toBe("c");
    expect(tab.text).toBe("mine");
    native.invoke.mockResolvedValueOnce({ text: "stale", version: "d" });
    const pending = inspectDisk(tab);
    tab.checking++;
    await pending;
    expect(tab.conflict?.version).toBe("c");
  });
});

it("finds a fuzzy command and executes the selected theme", async () => {
  await launch("test.md", "# Heading");
  key("KeyK", "k");
  await tick();
  const input = document.querySelector<HTMLInputElement>(".query input")!;
  input.value = "aurora";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  expect(document.querySelector(".highlighted")?.textContent).toContain("极光");
  key("Enter", "Enter", { ctrlKey: false });
  await vi.waitFor(() => expect(root().dataset.theme).toBe("aurora"));
  expect(document.querySelector("dialog")).toBeNull();
});
it("replaces literal matches in the editor and can undo the batch", async () => {
  await launch("test.txt", "alpha * alpha");
  key("KeyH", "h");
  await vi.waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
  const [query, replacement] = document.querySelectorAll<HTMLInputElement>(".findbar input");
  for (const [field, value] of [
    [query, "alpha"],
    [replacement, "beta"],
  ] as const) {
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
  }
  const button = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === "全部替换",
  )!;
  button.click();
  await tick();
  expect(document.querySelector(".cm-content")?.textContent).toBe("beta * beta");
  document.querySelector<HTMLElement>(".cm-content")!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "z",
      code: "KeyZ",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
  await tick();
  expect(document.querySelector(".cm-content")?.textContent).toBe("alpha * alpha");
});
it("unmounts the effect host on blur and when returning to Paper White", async () => {
  let focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  await launch("demo.md", "# Heading");
  click("切换收藏主题");
  await vi.waitFor(() => expect(document.querySelector(".atmosphere")).toBeTruthy());
  focused = false;
  window.dispatchEvent(new Event("blur"));
  await tick();
  expect(document.querySelector(".atmosphere")).toBeNull();
  focused = true;
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(document.querySelector(".atmosphere")).toBeTruthy());
  click("切换收藏主题");
  await vi.waitFor(() => expect(document.querySelector(".atmosphere")).toBeNull());
  expect(root().dataset.theme).toBe("white");
});

it("corrects an offscreen source line after CodeMirror measures it", async () => {
  const { jump } = await import("../src/sync/scroll");
  const scrollDOM = document.createElement("div");
  Object.defineProperty(scrollDOM, "clientHeight", { value: 600 });
  document.body.append(scrollDOM);
  let blockTop = 800;
  type View = import("@codemirror/view").EditorView;
  const view = {
    dom: scrollDOM,
    scrollDOM,
    documentPadding: { top: 20 },
    state: { doc: { lines: 100, line: (n: number) => ({ from: n }) } },
    lineBlockAt: () => ({ top: blockTop, height: 20 }),
    requestMeasure(m: { read: (v: View) => number; write: (n: number, v: View) => void }) {
      blockTop = 876;
      m.write(m.read(this as unknown as View), this as unknown as View);
    },
  };
  jump(view as unknown as View, null, 42);
  expect(scrollDOM.scrollTop).toBe(776);
});
it("restores a clean document and leaves edited content intact when another version arrives", async () => {
  await launch("sample.txt", "one");
  native.invoke.mockImplementation(async (cmd) =>
    cmd === "disk_change" ? { version: "external", text: "disk" } : null,
  );
  native.listeners.get("disk-change")!({ payload: 1 });
  await vi.waitFor(() => expect(document.querySelector(".literal")?.textContent).toBe("disk"));
  click("源码");
  await vi.waitFor(() => expect(document.querySelector(".cm-content")).toBeTruthy());
  // Exercise the actual editor through a paste event.
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files: [], getData: () => "mine" } });
  document.querySelector(".cm-content")!.dispatchEvent(event);
  await tick();
  native.invoke.mockImplementation(async (cmd) =>
    cmd === "disk_change" ? { version: "external2", text: "newer" } : null,
  );
  native.listeners.get("disk-change")!({ payload: 1 });
  await vi.waitFor(() =>
    expect(document.querySelector(".conflict")?.textContent).toContain("保留本地"),
  );
  expect(document.querySelector(".cm-content")?.textContent).toContain("mine");
});

it("waits for a native shortcut probe before persisting a new combination", async () => {
  await launch("sample.md", "# Test");
  key("Comma", ",");
  await tick();
  const record = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].find((b) =>
    b.textContent?.includes("Alt+Shift+M"),
  )!;
  record.click();
  await tick();
  key("KeyJ", "J", { ctrlKey: false, altKey: true, shiftKey: true });
  await tick();
  expect(native.invoke).toHaveBeenCalledWith("probe_key", { binding: "Alt+Shift+J" });
  expect(native.invoke.mock.calls.find(([cmd]) => cmd === "update_preferences")).toBeUndefined();
  native.listeners.get("recorded-key")!({ payload: true });
  await vi.waitFor(() =>
    expect(native.invoke).toHaveBeenCalledWith("update_preferences", {
      patch: { shortcut: "Alt+Shift+J" },
    }),
  );
});
it("inserts the path returned by native image storage into the active Markdown tab", async () => {
  await launch("sample.md", "# Test");
  click("源码");
  await vi.waitFor(() => expect(document.querySelector(".cm-content")).toBeTruthy());
  const content = document.querySelector<HTMLElement>(".cm-content")!;
  content.focus();
  native.invoke.mockImplementation(async (cmd) =>
    cmd === "paste_image" ? "assets/example.png" : null,
  );
  const event = new Event("paste", { bubbles: true, cancelable: true });
  const png = {
    type: "image/png",
    size: 3,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  };
  // File.arrayBuffer is not available in every DOM test environment.
  Object.setPrototypeOf(png, File.prototype);
  Object.defineProperty(event, "clipboardData", { value: { files: [png] } });
  content.dispatchEvent(event);
  await vi.waitFor(() => expect(content.textContent).toContain("![](assets/example.png)"));
  expect(native.invoke).toHaveBeenCalledWith("paste_image", new Uint8Array([1, 2, 3]), {
    headers: { "x-document-id": "1" },
  });
});
describe("file actions", () => {
  it("selects just the stem, keeps unsaved edits across rename and exports the active buffer", async () => {
    await launch("/work/draft.1.md", "# Original");
    click("源码");
    await vi.waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
    const { EditorView } = await import("@codemirror/view");
    const editor = EditorView.findFromDOM(document.querySelector(".cm-editor")!)!;
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: " revision" } });
    await tick();
    key("F2", "F2", { ctrlKey: false });
    await tick();
    const input = document.querySelector<HTMLInputElement>("[aria-label=新文件名]")!;
    expect(input.selectionEnd).toBe("draft.1".length);
    input.value = "changed.md";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    native.invoke.mockImplementation(async (cmd) =>
      cmd === "rename_file" ? "/work/changed.md" : null,
    );
    input.form!.requestSubmit();
    await vi.waitFor(() =>
      expect(document.querySelector(".tabname")?.textContent).toContain("changed.md"),
    );
    expect(document.querySelector(".close i")).toBeTruthy();
    expect(editor.state.doc.toString()).toBe("# Original revision");
    key("KeyR", "R", { shiftKey: true });
    expect(native.invoke).toHaveBeenCalledWith("reveal_file", { key: 1 });
    key("KeyE", "E", { shiftKey: true });
    await vi.waitFor(() =>
      expect(native.invoke).toHaveBeenCalledWith("export_document", {
        key: 1,
        format: "html",
        html: expect.stringContaining("Original revision"),
      }),
    );
    expect(document.querySelector(".close i")).toBeTruthy();
  });
  it("keeps the original tab and shows the rename error inline", async () => {
    await launch("/work/.env", "abc");
    key("F2", "F2", { ctrlKey: false });
    await tick();
    const input = document.querySelector<HTMLInputElement>("[aria-label=新文件名]")!;
    expect(input.selectionEnd).toBe(4);
    input.value = "other.env";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    native.invoke.mockRejectedValueOnce("文件已存在");
    input.form!.requestSubmit();
    await vi.waitFor(() =>
      expect(document.querySelector("dialog p")?.textContent).toContain("文件已存在"),
    );
    expect(document.querySelector(".tabname")?.textContent).toContain(".env");
  });
});
it("edits large documents at multiple ranges, immediately splits and restores the original on undo", async () => {
  const original = "# Original\n" + "A long line of text.\n".repeat(3500);
  await launch("/notes.md", original);
  click("源码");
  await vi.waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
  const { EditorView } = await import("@codemirror/view");
  const view = EditorView.findFromDOM(document.querySelector(".cm-editor")!)!;
  view.dispatch({
    changes: [
      { from: 2, to: 10, insert: "Changed" },
      { from: original.length, insert: "End" },
    ],
  });
  await tick();
  click("双栏分屏");
  await tick();
  expect(document.querySelector(".paper h1")?.textContent).toBe("Changed");
  expect(document.querySelector(".paper")?.textContent).toContain("End");
  const { undo } = await import("@codemirror/commands");
  undo(view);
  await tick();
  expect(document.querySelector(".close i")).toBeNull();
});
