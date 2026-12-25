// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, tick, unmount } from "svelte";
import App from "../src/app/App.svelte";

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
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => {}) }));

let app: ReturnType<typeof mount> | undefined;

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

describe("phase 2 lightweight workspace sidebar", () => {
  it("opens a folder, expands subdirectories, searches across files and integrates with command palette", async () => {
    const folderSnap = {
      root: "/notes",
      name: "notes",
      entries: [
        { path: "/notes/docs", name: "docs", is_dir: true, supported: false, ext: "" },
        { path: "/notes/README.md", name: "README.md", is_dir: false, supported: true, ext: "md" },
      ],
      files: [
        { path: "/notes/README.md", relative: "README.md", name: "README.md" },
        { path: "/notes/docs/guide.md", relative: "docs/guide.md", name: "guide.md" },
      ],
    };

    native.invoke.mockImplementation(async (cmd, args) => {
      if (cmd === "mail" || cmd === "documents") return [];
      if (cmd === "recents") return { enabled: true, days: 0, system: false, items: [] };
      if (cmd === "preferences") return {};
      if (cmd === "pick_folder") return folderSnap;
      if (cmd === "folder_children" && args?.dir === "/notes/docs")
        return [
          {
            path: "/notes/docs/guide.md",
            name: "guide.md",
            is_dir: false,
            supported: true,
            ext: "md",
          },
        ];
      if (cmd === "search_workspace")
        return [
          {
            path: "/notes/docs/guide.md",
            relative: "docs/guide.md",
            name: "guide.md",
            matches: [
              {
                line: 3,
                column: 1,
                preview: "MarkPulse workspace search hit",
                match_start: 0,
                match_end: 9,
              },
            ],
          },
        ];
      return null;
    });

    app = mount(App, { target: document.body });
    await vi.waitFor(() => expect(document.querySelector(".home")).toBeTruthy());

    // Open folder from home action button.
    const openFolderBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".home .actions button"),
    ).find((b) => b.textContent?.includes("打开文件夹"))!;
    openFolderBtn.click();
    await vi.waitFor(() => expect(document.querySelector(".sidebar .folder-head")).toBeTruthy());
    expect(document.querySelector(".sidebar .folder-head strong")?.textContent).toBe("notes");

    // Expand docs folder lazily.
    const docsBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".sidebar .tree-main"),
    ).find((b) => b.textContent?.includes("docs"))!;
    docsBtn.click();
    await vi.waitFor(() =>
      expect(document.querySelector(".sidebar")?.textContent).toContain("guide.md"),
    );

    // Click guide.md to open it via workspace routing.
    const guideBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".sidebar .tree-main"),
    ).find((b) => b.textContent?.includes("guide.md"))!;
    guideBtn.click();
    expect(native.invoke).toHaveBeenCalledWith("open_workspace_file", {
      path: "/notes/docs/guide.md",
    });

    // Switch to workspace search with Ctrl+Shift+G and run query.
    key("KeyG", "G", { shiftKey: true });
    await tick();
    const searchInput = document.querySelector<HTMLInputElement>('input[aria-label="跨文件搜索"]')!;
    searchInput.value = "MarkPulse";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    searchInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }),
    );
    await vi.waitFor(() =>
      expect(document.querySelector(".search-hit")?.textContent).toContain(
        "MarkPulse workspace search hit",
      ),
    );
    expect(document.querySelector(".search-hit mark")?.textContent).toBe("MarkPulse");

    // Clicking an unopened search hit preserves query across async Rust mail delivery.
    const hitBtn = document.querySelector<HTMLButtonElement>(".search-hit")!;
    hitBtn.click();
    expect(native.invoke).toHaveBeenCalledWith("open_workspace_file", {
      path: "/notes/docs/guide.md",
    });
    native.invoke.mockImplementationOnce(async (cmd) => {
      if (cmd === "mail")
        return [
          {
            type: "open",
            id: 2,
            file: { path: "/notes/docs/guide.md", text: "line1\nline2\nMarkPulse hit" },
          },
        ];
      return null;
    });
    native.listeners.get("mail")?.({});
    await vi.waitFor(() => expect(document.querySelector(".reader")).toBeTruthy());
    key("KeyF", "f");
    await tick();
    expect(document.querySelector<HTMLInputElement>(".findbar input")?.value).toBe("MarkPulse");
    key("Escape", "Escape", { ctrlKey: false });
    await tick();

    // Toggle sidebar off and back on with Ctrl+Shift+B.
    key("KeyB", "B", { shiftKey: true });
    await tick();
    expect(document.querySelector(".sidebar")).toBeNull();
    key("KeyB", "B", { shiftKey: true });
    await tick();
    expect(document.querySelector(".sidebar")).toBeTruthy();

    // Command palette includes unopened workspace files.
    key("KeyK", "k");
    await tick();
    const paletteInput = document.querySelector<HTMLInputElement>(".query input")!;
    paletteInput.value = "guide";
    paletteInput.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
    expect(document.querySelector(".highlighted")?.textContent).toContain("guide.md");
  });
});
