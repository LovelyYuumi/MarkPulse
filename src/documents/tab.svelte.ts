import { SvelteMap } from "svelte/reactivity";
import type { EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";

import type { Anchor } from "./navigation";
import { documentFormat } from "./format";

export interface Snapshot {
  path: string | null;
  text: string;
  saved: string;
  editing: boolean;
  live?: boolean;
  split: boolean;
  readTop: number;
  sourceTop: number;
  history?: unknown;
  whiteSheet?: boolean;
  pinned?: boolean;
  query?: string;
  pdf?: {
    page: number;
    zoom: number;
    sidebar: boolean;
    offset?: number;
    rotation?: number;
    layout?: number;
    bookmarks?: boolean;
  };
}
export class Tab {
  readonly id!: number;
  path = $state<string | null>(null);
  format = $derived(documentFormat(this.path));
  text = $state("");
  saved = $state("");
  editing = $state(false);
  live = $state(true);
  split = $state(false);
  canSplit = $derived(["markdown", "csv"].includes(this.format.kind));
  view = $state.raw<EditorView>();
  revision = $state(0);
  checking = 0;
  conflict = $state.raw<{ version?: string; text?: string; missing?: boolean; quiet?: boolean }>();
  outline = $state(false);
  chartIndex = $state(false);
  chartStates = new SvelteMap<number, "folded" | "code">();
  pendingLine?: number;
  pendingCursor?: Anchor;
  seek?: Anchor;
  readLine = 1;
  percent?: number;
  knownPages = 0;
  pinned = $state(false);
  justSaved = $state(false);
  query = $state("");
  sensitive = $state(false);
  wholeWord = $state(false);
  regex = $state(false);
  matchIndex = 0;
  splitRatio = $state(50);
  beforeSplitEditing?: boolean;
  allowRemoteImages = $state(false);
  allowOutsideImages = $state(false);
  markMatches?: (hits: import("../commands/find").Match[], current: number, move: boolean) => void;
  hash = $state("");
  pdfOffset = 0;
  rotation = $state(0);
  layout = $state(0);
  bookmarks = $state(false);
  pdfSearchStart?: { page: number; top: number; left: number };
  pdfCancel?: () => void;
  pdfFindFocus?: () => void;
  moving = $state(false);
  saving = $state(false);
  readTop = 0;
  sourceTop = 0;
  editor?: EditorState;
  history?: unknown;
  isPdf = $derived(this.format.kind === "pdf");
  whiteSheet = $state(false);
  pdfPage = $state(1);
  pdfCount = $state(0);
  pdfZoom = $state(0);
  pdfScale = $state(1);
  pdfSidebar = $state(false);
  pdfFind = $state(false);
  pdfGoto?: (page: number) => void;
  dirty = $derived(this.text !== this.saved);
  name = $derived(this.path?.split(/[\\/]/).pop() ?? "未命名 " + this.id);
  constructor(id: number, init: Partial<Snapshot> = {}) {
    this.id = id;
    this.text = init.text ?? "";
    this.path = init.path ?? null;
    this.whiteSheet = !!init.whiteSheet;
    this.pinned = !!init.pinned;
    this.query = init.query ?? "";
    this.editing = !this.isPdf && (init.editing ?? !init.path);
    this.live = init.live ?? true;
    if (this.isPdf) {
      this.pdfOffset = init.pdf?.offset ?? 0;
      this.rotation = init.pdf?.rotation ?? 0;
      this.layout = init.pdf?.layout ?? 0;
      this.bookmarks = !!init.pdf?.bookmarks;
      this.pdfPage = init.pdf?.page ?? 1;
      this.pdfZoom = init.pdf?.zoom ?? 0;
      this.pdfSidebar = init.pdf?.sidebar ?? window.innerWidth >= 820;
    }
    this.split = !!init.split && this.canSplit;
    this.saved = init.saved ?? this.text;
    this.readTop = init.readTop ?? 0;
    this.sourceTop = init.sourceTop ?? 0;
    this.history = init.history;
  }
  snapshot(history?: unknown): Snapshot {
    return {
      path: this.path,
      text: this.text,
      saved: this.saved,
      editing: this.editing,
      live: this.live,
      split: this.split,
      readTop: this.readTop,
      sourceTop: this.sourceTop,
      history: history ?? this.history,
      whiteSheet: this.whiteSheet,
      pinned: this.pinned,
      query: this.query,
      pdf: this.isPdf
        ? {
            page: this.pdfPage,
            zoom: this.pdfZoom,
            sidebar: this.pdfSidebar,
            offset: this.pdfOffset,
            rotation: this.rotation,
            layout: this.layout,
            bookmarks: this.bookmarks,
          }
        : undefined,
    };
  }
}
