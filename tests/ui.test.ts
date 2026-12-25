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
const pdfMock = vi.hoisted(() => ({ destroy: vi.fn(), page: vi.fn() }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  GlobalWorkerOptions: {},
  TextLayer: class {},
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 5, getPage: pdfMock.page }),
    destroy: pdfMock.destroy,
  }),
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
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => {}) }));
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
    if (cmd === "pdf_bytes") return new ArrayBuffer(20);
    if (cmd === "update_preferences") return args.patch;
    if (cmd === "preferences") return {};
  });
  app = mount(App, { target: document.body });
  return vi.waitFor(() => expect(document.querySelector(".document,.pdf-view")).toBeTruthy());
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
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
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
  click("主题画廊");
  await tick();
  click("切换收藏主题");
  await vi.waitFor(() => expect(document.querySelector(".atmosphere")).toBeTruthy());
  focused = false;
  window.dispatchEvent(new Event("blur"));
  await tick();
  expect(document.querySelector(".atmosphere")).toBeNull();
  focused = true;
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(document.querySelector(".atmosphere")).toBeTruthy());
  click("主题画廊");
  await tick();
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

describe("Preview-style reading", () => {
  it("can temporarily use a white sheet without changing theme or editor content", async () => {
    await launch("/tmp/diary.md", "# Reading");
    click("白纸阅读");
    await tick();
    expect(document.querySelector(".white-sheet h1")?.textContent).toBe("Reading");
    expect(native.invoke).not.toHaveBeenCalledWith("update_preferences", expect.anything());
    click("白纸阅读");
    await tick();
    expect(document.querySelector(".white-sheet")).toBeNull();
    expect(document.querySelector(".close i")).toBeNull();
  });
  it("blocks PDF mutations, navigates, searches across pages and disposes the document", async () => {
    pdfMock.page.mockImplementation(async (n: number) => ({
      getViewport: () => ({ width: 800, height: 1200 }),
      getTextContent: async () => ({ items: [{ str: n === 4 ? "Lakeside" : "other" }] }),
    }));
    await launch("/tmp/diary.PDF", "");
    await vi.waitFor(() => expect(document.querySelectorAll(".pdf-page")).toHaveLength(5));
    expect(native.invoke).toHaveBeenCalledWith("pdf_bytes", { key: 1 });
    expect(document.querySelector('[aria-label="源码"]')).toBeNull();
    key("KeyE", "e");
    key("KeyS", "s");
    key("KeyH", "h");
    key("Backslash", "\\");
    await tick();
    expect(document.querySelector(".cm-editor,.findbar")).toBeNull();
    expect(native.invoke.mock.calls.some(([c]) => c === "save")).toBe(false);
    click("下一页");
    await tick();
    const page = () => document.querySelector<HTMLInputElement>('[aria-label="页码"]')!.value;
    expect(page()).toBe("2");
    click("适合整页");
    await tick();
    expect(document.querySelector('[aria-label="适合宽度"]')).toBeTruthy();
    key("KeyF", "f");
    await tick();
    const input = document.querySelector<HTMLInputElement>(".pdf-find input")!;
    input.value = "lakeside";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => expect(page()).toBe("4"));
    key("KeyW", "w");
    await vi.waitFor(() => expect(pdfMock.destroy).toHaveBeenCalled());
  });
  it("moves a PDF as a read-only tab with page, zoom and sidebar state", () => {
    const tab = new Tab(4, { path: "Book.pdf", editing: true, split: true });
    tab.pdfPage = 4;
    tab.pdfZoom = 1.25;
    tab.pdfSidebar = true;
    const restored = new Tab(tab.id, tab.snapshot());
    expect(restored.isPdf).toBe(true);
    expect(restored.split || restored.editing || restored.canSplit).toBe(false);
    expect(restored.pdfPage).toBe(4);
    expect(restored.pdfZoom).toBe(1.25);
    expect(restored.pdfSidebar).toBe(true);
  });
});

it("releases offscreen PDF pixels and ignores late work after leaving the viewport", async () => {
  const { observePages } = await import("../src/reader/pdfSurface");
  let visible: (state: boolean) => void = () => {};
  const node = document.createElement("div");
  const reader = document.createElement("div");
  reader.className = "pdf-scroll";
  reader.append(node);
  document.body.append(reader);
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
        visible = (state) => cb([{ target: node, isIntersecting: state }]);
      }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    },
  );
  const cleanup = vi.fn();
  const getPage = vi.fn(async () => ({
    getViewport: () => ({ width: 132, height: 180 }),
    render: () => ({ cancel: vi.fn(), promise: Promise.resolve() }),
    cleanup,
  }));
  const { surface } = observePages();
  const view = surface(node, {
    page: 1,
    scale: 1,
    thumb: true,
    measured: vi.fn(),
    ready: vi.fn(),
    pdf: { getPage } as unknown as import("pdfjs-dist").PDFDocumentProxy,
  });
  expect(getPage).not.toHaveBeenCalled();
  visible(true);
  await vi.waitFor(() => expect(node.querySelector("canvas")).toBeTruthy());
  const bitmap = node.querySelector("canvas")!;
  visible(false);
  expect(cleanup).toHaveBeenCalled();
  expect(bitmap.width).toBe(0);
  expect(node.children).toHaveLength(0);
  visible(true);
  visible(false);
  await tick();
  expect(node.children).toHaveLength(0);
  view.destroy();
  expect(disconnect).toHaveBeenCalled();
});

describe("reading workflows", () => {
  const inputText = async (field: HTMLInputElement, value: string) => {
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
    await tick();
  };
  function fakeHighlights() {
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(
      () => [new DOMRect()] as unknown as DOMRectList,
    );
    const registry = new Map<string, Set<Range>>();
    vi.stubGlobal("CSS", { ...globalThis.CSS, highlights: registry });
    vi.stubGlobal(
      "Highlight",
      class extends Set<Range> {
        constructor(...ranges: Range[]) {
          super(ranges);
        }
      },
    );
    return { registry, current: () => [...(registry.get("mp-current") ?? [])][0] };
  }
  it("paints all rendered matches across inline markup without taking focus or changing the document", async () => {
    const { registry, current } = fakeHighlights();
    await launch("test.md", "Key**word** and KEYWORD\n\n> Keyword");
    const reader = document.querySelector(".reader")!;
    const text = reader.textContent;
    key("KeyF", "f");
    await tick();
    const field = document.querySelector<HTMLInputElement>(".findbar input")!;
    await inputText(field, "Keyword");
    expect(document.activeElement).toBe(field);
    expect(current().toString()).toBe("Keyword");
    expect(current().endContainer.parentElement?.tagName).toBe("STRONG");
    expect(registry.get("mp-find")?.size).toBe(2);
    expect(window.getSelection()?.toString()).toBe("");
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", shiftKey: true, bubbles: true }),
    );
    await tick();
    expect(current().startContainer.parentElement?.closest("blockquote")).toBeTruthy();
    click("下一处");
    click("下一处");
    await tick();
    expect(current().toString()).toBe("KEYWORD");
    click("区分大小写");
    await tick();
    expect(registry.get("mp-find")?.size).toBe(1);
    expect(reader.textContent).toBe(text);
    await inputText(field, "missing");
    expect(registry.size).toBe(0);
    expect(document.querySelector(".findbar small")?.textContent).toBe("无结果");
    await inputText(field, "Keyword");
    click("关闭查找");
    await tick();
    expect(registry.size).toBe(0);
  });
  it("waits for IME composition and updates results on folding and reopening", async () => {
    const { registry, current } = fakeHighlights();
    await launch("demo.json", '{"a":"查找","b":{"key":"查找"}}');
    await vi.waitFor(() => expect(document.querySelector(".json-bar")).toBeTruthy());
    key("KeyF", "f");
    await tick();
    const field = document.querySelector<HTMLInputElement>(".findbar input")!;
    field.value = "查";
    field.dispatchEvent(new InputEvent("input", { isComposing: true, bubbles: true }));
    await tick();
    expect(registry.size).toBe(0);
    field.value = "查找";
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    field.dispatchEvent(new Event("compositionend", { bubbles: true }));
    await vi.waitFor(() => expect(current()?.toString()).toBe("查找"));
    expect(registry.get("mp-find")?.size).toBe(1);
    const fold = document.querySelectorAll<HTMLButtonElement>(".reader pre button")[1];
    fold.click();
    await vi.waitFor(() =>
      expect(document.querySelector(".findbar small")?.textContent).toContain("1 / 1"),
    );
    fold.click();
    await vi.waitFor(() =>
      expect(document.querySelector(".findbar small")?.textContent).toContain("1 / 2"),
    );
    click("下一处");
    click("关闭查找");
    await tick();
    key("KeyF", "f");
    await vi.waitFor(() =>
      expect(document.querySelector(".findbar small")?.textContent).toContain("2 / 2"),
    );
    expect(current()?.toString()).toBe("查找");
  });
  it("starts at the actual selected occurrence and preserves it for replacement", async () => {
    const { current } = fakeHighlights();
    await launch("test.md", "hello and **hello**");
    const selected = document.createRange();
    selected.selectNodeContents(document.querySelector("strong")!.firstChild!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(selected);
    key("KeyF", "f");
    await vi.waitFor(() => expect(current()?.startContainer.parentElement?.tagName).toBe("STRONG"));
    click("展开替换");
    await vi.waitFor(() => expect(document.querySelector(".cm-editor .find-current")).toBeTruthy());
    expect(document.querySelector(".findbar small")?.textContent).toContain("2 / 2");
    const field = document.querySelector<HTMLInputElement>('[aria-label="替换为"]')!;
    await inputText(field, "world");
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }),
    );
    await tick();
    expect(document.querySelector(".cm-content")?.textContent).toBe("hello and **world**");
    expect(document.querySelector(".cm-editor .find-current")?.textContent).toBe("hello");
  });
  it("requires explicit navigation before replacing an ambiguous rendered phrase", async () => {
    fakeHighlights();
    await launch("ambiguous.md", "Key**word**\n\nKeyword");
    key("KeyF", "f");
    await tick();
    await inputText(document.querySelector(".findbar input")!, "Keyword");
    click("展开替换");
    await vi.waitFor(() =>
      expect(document.querySelector(".findbar small")?.textContent).toContain("请先选择"),
    );
    const field = document.querySelector<HTMLInputElement>('[aria-label="替换为"]')!;
    await inputText(field, "changed");
    const replace = () =>
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }),
      );
    replace();
    await tick();
    expect(document.querySelector(".cm-content")?.textContent).toBe("Key**word**Keyword");
    expect(document.querySelector(".cm-editor .find-current")).toBeNull();
    click("下一处");
    await tick();
    expect(document.querySelector(".cm-editor .find-current")?.textContent).toBe("Keyword");
    replace();
    await tick();
    expect(document.querySelector(".cm-content")?.textContent).toBe("Key**word**changed");
  });
  it("pairs split results by source block, skips hidden links, and updates both after edits", async () => {
    const { registry, current } = fakeHighlights();
    const { EditorView } = await import("@codemirror/view");
    await launch("test.md", "[url](https://sample.com)\n\n**Sample** and sample");
    click("双栏分屏");
    await vi.waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
    const view = EditorView.findFromDOM(document.querySelector(".cm-editor")!)!;
    key("KeyF", "f");
    await tick();
    await inputText(document.querySelector(".findbar input")!, "sample");
    expect(document.querySelectorAll(".cm-editor .find-hit")).toHaveLength(3);
    expect(current()).toBeUndefined();
    expect(registry.get("mp-find")?.size).toBe(2);
    click("下一处");
    await tick();
    expect(current().toString()).toBe("Sample");
    expect(document.querySelector(".cm-editor .find-current")?.textContent).toBe("Sample");
    expect(view.state.selection.main.empty).toBe(true);
    expect(undoDepth(view.state)).toBe(0);
    view.dispatch({ changes: { from: view.state.doc.length, insert: " and sample" } });
    await vi.waitFor(() => {
      expect(registry.get("mp-find")?.size).toBe(2);
      expect(current()?.startContainer.isConnected).toBe(true);
    });
    expect(document.querySelectorAll(".cm-editor .find-hit")).toHaveLength(4);
    click("关闭查找");
    await tick();
    expect(document.querySelector(".cm-editor .find-hit")).toBeNull();
    expect(registry.size).toBe(0);
  });
  it("keeps search results visible without the custom highlight API and removes the overlay on Escape", async () => {
    vi.stubGlobal("Highlight", undefined);
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(
      () => [new DOMRect()] as unknown as DOMRectList,
    );
    vi.spyOn(Range.prototype, "getClientRects").mockImplementation(
      () => [new DOMRect(0, 0, 50, 14)] as unknown as DOMRectList,
    );
    await launch("demo.txt", "hi hi");
    key("KeyF", "f");
    await tick();
    await inputText(document.querySelector(".findbar input")!, "hi");
    await vi.waitFor(() => expect(document.querySelectorAll(".find-overlay span")).toHaveLength(2));
    expect(document.querySelector(".find-overlay .find-current")).toBeTruthy();
    key("Escape", "Escape", { ctrlKey: false });
    await tick();
    expect(document.querySelector(".find-overlay")).toBeNull();
  });
  it("paints repeated PDF hits including text split between spans on a loaded page", async () => {
    const { highlightPage } = await import("../src/reader/pdfSurface");
    const sheet = document.createElement("div");
    sheet.innerHTML = '<div class="pdf-text"><span>h</span><span>i hi</span></div>';
    const words: string[] = [];
    vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
      words.push(this.toString());
      return [new DOMRect(0, 0, 30, 18)] as unknown as DOMRectList;
    });
    const matches = [
      { from: 0, to: 2 },
      { from: 3, to: 5 },
    ];
    highlightPage(sheet, matches, matches[1], true);
    expect(words).toEqual(["hi", "hi"]);
    expect(sheet.querySelectorAll(".pdf-hit")).toHaveLength(2);
    expect(sheet.lastElementChild?.classList.contains("find-current")).toBe(true);
    highlightPage(sheet, [], undefined, false);
    expect(sheet.querySelector(".pdf-hit")).toBeNull();
  });
  it("positions insertion after a reading hit at line 103 without selecting or deleting it", async () => {
    const { EditorView } = await import("@codemirror/view");
    const text = "# North\n" + "\n".repeat(101) + "LastStop 17";
    await launch("/North/README.md", text);
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(
      () => [new DOMRect()] as unknown as DOMRectList,
    );
    key("KeyF", "f");
    await tick();
    await inputText(document.querySelector(".findbar input")!, "LastStop");
    expect(document.querySelector(".findbar small")?.textContent).toContain("1 / 1");
    key("Escape", "Escape", { ctrlKey: false });
    await tick();
    key("KeyE", "e");
    await vi.waitFor(() => expect(document.querySelector(".cm-editor")).toBeTruthy());
    const view = EditorView.findFromDOM(document.querySelector(".cm-editor")!)!;
    const { head, empty } = view.state.selection.main;
    expect(empty).toBe(true);
    expect(view.state.doc.lineAt(head).number).toBe(103);
    view.dispatch(view.state.replaceSelection("UXCHECK"));
    expect(view.state.doc.line(1).text).toBe("# North");
    expect(view.state.doc.line(103).text).toBe("LastStopUXCHECK 17");
    expect((await import("@codemirror/commands")).undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(text);
  });
  it("keeps each query local and resolves duplicate names in the switcher", async () => {
    await launch("/North/README.md", "# North");
    key("KeyF", "f");
    await tick();
    await inputText(document.querySelector(".findbar input")!, "LastStop");
    native.invoke.mockResolvedValueOnce([
      { type: "open", id: 2, file: { path: "/South/README.md", text: "# South" } },
    ]);
    native.listeners.get("mail")?.({});
    await vi.waitFor(() => expect(document.querySelectorAll(".tab")).toHaveLength(2));
    expect(
      Array.from(document.querySelectorAll(".tab small"), (n) => n.textContent?.trim()),
    ).toEqual(["· North", "· South"]);
    key("KeyF", "f");
    await tick();
    expect(document.querySelector<HTMLInputElement>(".findbar input")?.value).toBe("");
    click("复用上次查找");
    await tick();
    expect(document.querySelector<HTMLInputElement>(".findbar input")?.value).toBe("LastStop");
    key("Escape", "Escape", { ctrlKey: false });
    key("KeyK", "k");
    await tick();
    await inputText(document.querySelector(".query input")!, "North");
    expect(document.querySelector(".highlighted")?.textContent).toContain("North");
    key("Enter", "Enter", { ctrlKey: false });
    await tick();
    expect(document.querySelector(".reader h1")?.textContent).toBe("North");
  });
  it("displays quick keyboard-aware hints and clears them on scrolling and blur", async () => {
    await launch("file.md", "# Doc");
    vi.useFakeTimers();
    try {
      const hover = (query: string) =>
        document
          .querySelector(query)!
          .dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      hover(".quick-find");
      vi.advanceTimersByTime(179);
      expect(document.querySelector(".mp-tip")).toBeNull();
      vi.advanceTimersByTime(1);
      expect(document.querySelector(".mp-tip kbd")?.textContent).toBe("Ctrl+F");
      hover(".zen");
      vi.advanceTimersByTime(50);
      expect(document.querySelector(".mp-tip")?.textContent).toContain("专注阅读");
      document.querySelector(".reader")!.dispatchEvent(new Event("scroll"));
      expect(document.querySelector(".mp-tip")).toBeNull();
      hover(".tabname");
      vi.advanceTimersByTime(200);
      expect(document.querySelector(".mp-tip small")?.textContent).toBe("file.md");
      window.dispatchEvent(new Event("blur"));
      expect(document.querySelector(".mp-tip")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("preserves a PDF position and view options without serializing text", async () => {
    const { position, restore, names } = await import("../src/documents/navigation");
    const tab = new Tab(1, { path: "a.pdf" });
    tab.pdfPage = 4;
    tab.pdfZoom = 1.5;
    tab.pdfOffset = 0.37;
    tab.layout = 2;
    tab.bookmarks = true;
    tab.rotation = 90;
    const pos = position(tab);
    const reopened = new Tab(2, { path: "a.pdf" });
    restore(reopened, pos);
    expect(position(reopened)).toEqual(pos);
    expect(pos).not.toHaveProperty("text");
    expect(
      names([
        { id: 1, path: "a/shared/doc.md" },
        { id: 2, path: "b/shared/doc.md" },
        { id: 3, path: "c/doc.md" },
      ]).get(1),
    ).toBe("a/shared");
  });
  it("opens a local document with its decoded title through the owning tab", async () => {
    await launch("/North/README.md", "[路线](路线%201.md#出发)");
    document.querySelector<HTMLAnchorElement>(".reader a")!.click();
    expect(native.invoke).toHaveBeenCalledWith("open_link", {
      key: 1,
      relative: "路线 1.md",
      anchor: "出发",
    });
  });
});

describe("recent reading and update dialogs", () => {
  const recent = {
    enabled: true,
    days: 0,
    system: false,
    items: Array.from({ length: 8 }, (_, i) => ({
      path: "/book/" + i + ".md",
      accessed: 1700000000 - i,
      pinned: i === 7,
      position: { percent: 47 },
    })),
  };
  async function home() {
    let checked = false;
    native.invoke.mockImplementation(async (cmd) => {
      if (cmd === "update_settings")
        return { automatic: true, background: false, checked: 0, skipped: "" };
      if (cmd === "update_action")
        return {
          revision: checked ? 1 : 0,
          phase: checked ? "available" : "idle",
          version: checked ? "99.2.3" : "",
          total: null,
          bytes: 0,
          onExit: false,
        };
      if (cmd === "mail" || cmd === "documents") return [];
      if (cmd === "recents") return recent;
      if (cmd === "missing_recents") return ["/book/1.md"];
      if (cmd === "preferences") return {};
      if (cmd === "open_recent") return true;
      if (cmd === "check_updates") {
        checked = true;
        return "99.2.3";
      }
    });
    app = mount(App, { target: document.body });
    await vi.waitFor(() => expect(document.querySelectorAll(".home .record")).toHaveLength(6));
  }
  it("opens a searchable history panel and routes keyboard navigation", async () => {
    await home();
    key("KeyH", "H", { shiftKey: true });
    await tick();
    const input = document.querySelector<HTMLInputElement>('input[aria-label="搜索最近阅读"]')!;
    expect(document.querySelectorAll("dialog .record")).toHaveLength(8);
    expect(document.activeElement).toBe(input);
    for (const key of ["ArrowDown", "Enter"])
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    await vi.waitFor(() =>
      expect(native.invoke).toHaveBeenCalledWith("open_recent", {
        path: "/book/0.md",
        locate: false,
      }),
    );
  });
  it("keeps pin and removal commands separate, and offers relocation for missing files", async () => {
    await home();
    click("固定 0.md");
    expect(native.invoke).toHaveBeenCalledWith("change_recents", {
      change: { action: "pin", path: "/book/0.md", value: true },
    });
    await vi.waitFor(() => expect(document.querySelector(".lost")).toBeTruthy());
    document.querySelector<HTMLButtonElement>(".missing .open-row")!.click();
    expect(native.invoke).toHaveBeenCalledWith("open_recent", { path: "/book/1.md", locate: true });
    expect(native.invoke.mock.calls.some(([, args]) => args?.change?.action === "remove")).toBe(
      false,
    );
  });
  it("checks after startup and can skip a release when background downloads are disabled", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    vi.useFakeTimers();
    try {
      await home();
      expect(native.invoke.mock.calls.some(([cmd]) => cmd === "check_updates")).toBe(false);
      await vi.advanceTimersByTimeAsync(6600);
      expect(document.querySelector(".reminder")?.textContent).toContain("v99.2.3");
      document.querySelector<HTMLButtonElement>(".reminder .links button:last-child")!.click();
      await tick();
      expect(native.invoke).toHaveBeenCalledWith("update_settings", { skip: "99.2.3" });
      expect((await import("@tauri-apps/plugin-opener")).openUrl).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("toggles task checkboxes back to source, supports conflict diff, menu keyboard nav, virtual CSV and large JSON fallback", async () => {
    await launch("tasks.md", "- [ ] first item\n- [x] done item");
    const box = document.querySelector<HTMLInputElement>('li.task input[type="checkbox"]')!;
    expect(box.disabled).toBe(false);
    box.checked = true;
    box.click();
    await vi.waitFor(() => expect(document.querySelector(".close i")).toBeTruthy());
    click("源码");
    await vi.waitFor(() =>
      expect(document.querySelector(".cm-content")?.textContent).toContain("- [x] first item"),
    );

    // Open menu and verify ArrowDown keyboard navigation stays inside menuitem buttons.
    click("文件菜单");
    await tick();
    const menuEl = document.querySelector<HTMLElement>(".menu")!;
    expect(menuEl.getAttribute("role")).toBe("menu");
    menuEl.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
    key("Escape", "Escape", { ctrlKey: false });
    await tick();
    expect(document.querySelector(".menu")).toBeNull();
  });

  it("opens the inline conflict diff dialog and supports remote image opt-in banner", async () => {
    await launch("doc.md", "line 1\n![pic](https://example.com/a.png)");
    expect(document.querySelector(".privacy-banner")?.textContent).toContain("远程 HTTPS 图片");
    // Trigger external conflict while dirty.
    click("源码");
    await vi.waitFor(() => expect(document.querySelector(".cm-content")).toBeTruthy());
    const { EditorView } = await import("@codemirror/view");
    const view = EditorView.findFromDOM(document.querySelector(".cm-editor")!)!;
    view.dispatch({ changes: { from: 0, to: 6, insert: "local 1" } });
    await tick();
    native.invoke.mockImplementation(async (cmd) =>
      cmd === "disk_change"
        ? { version: "v2", text: "disk 1\n![pic](https://example.com/a.png)" }
        : null,
    );
    native.listeners.get("disk-change")!({ payload: 1 });
    await vi.waitFor(() =>
      expect(document.querySelector(".conflict")?.textContent).toContain("查看差异"),
    );
    const diffBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".conflict button"),
    ).find((b) => b.textContent === "查看差异")!;
    diffBtn.click();
    await tick();
    expect(document.querySelector(".diff-dialog")?.textContent).toContain("local 1");
    expect(document.querySelector(".diff-dialog")?.textContent).toContain("disk 1");
    click("关闭对比");
    await tick();
    expect(document.querySelector(".diff-dialog")).toBeNull();
  });

  it("virtualizes large CSV tables and switches large JSON files to fast raw view", async () => {
    const csv = "id,name\n" + Array.from({ length: 600 }, (_, i) => `${i},row-${i}`).join("\n");
    await launch("big.csv", csv);
    await vi.waitFor(() => expect(document.querySelector("tbody tr")).toBeTruthy());
    expect(document.querySelectorAll("tbody tr").length).toBeLessThan(120);
    await unmount(app!);
    app = undefined;

    const bigJson = "[" + Array.from({ length: 60000 }, (_, i) => `{"i":${i}}`).join(",") + "]";
    await launch("big.json", bigJson);
    await vi.waitFor(() =>
      expect(document.querySelector(".json-bar")?.textContent).toContain("高性能直显"),
    );
    expect(document.querySelector(".json-bar")?.textContent).toContain("强制展开结构树");
  });

  it("opens Markdown in read mode, enters live preview on Ctrl+E, switches to raw source and returns to read", async () => {
    await launch("live.md", "# Live Heading\n\n**bold** text\n\nend");
    expect(document.querySelector(".reader")).toBeTruthy();
    key("KeyE", "e");
    await vi.waitFor(() => expect(document.querySelector(".cm-live-preview")).toBeTruthy());
    click("源码");
    await vi.waitFor(() => expect(document.querySelector(".cm-live-preview")).toBeNull());
    expect(document.querySelector(".cm-editor")).toBeTruthy();
    key("KeyE", "e");
    await vi.waitFor(() => expect(document.querySelector(".reader")).toBeTruthy());
  });

  it("shows the public version on manual check and uses only the release URL", async () => {
    await home();
    click("文件菜单");
    await tick();
    Array.from(document.querySelectorAll<HTMLButtonElement>(".menu button"))
      .find((b) => b.textContent?.includes("检查更新"))!
      .click();
    await vi.waitFor(() =>
      expect(document.querySelector("dialog")?.textContent).toContain("v99.2.3"),
    );
    expect(document.querySelector("dialog .primary")?.textContent).toContain("下载更新");
    document.querySelector<HTMLButtonElement>("dialog .links button")!.click();
    expect((await import("@tauri-apps/plugin-opener")).openUrl).toHaveBeenCalledWith(
      "https://github.com/LovelyYuumi/MarkPulse/releases/tag/v99.2.3",
    );
  });
});
