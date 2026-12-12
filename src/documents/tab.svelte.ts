import type { EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";

import { documentFormat } from "./format";

export interface Snapshot {
  path: string | null;
  text: string;
  saved: string;
  editing: boolean;
  split: boolean;
  readTop: number;
  sourceTop: number;
  history?: unknown;
}
export class Tab {
  readonly id!: number;
  path = $state<string | null>(null);
  format = $derived(documentFormat(this.path));
  text = $state("");
  saved = $state("");
  editing = $state(false);
  split = $state(false);
  canSplit = $derived(["markdown", "csv"].includes(this.format.kind));
  view = $state.raw<EditorView>();
  revision = $state(0);
  checking = 0;
  conflict = $state.raw<{ version?: string; text?: string; missing?: boolean; quiet?: boolean }>();
  outline = $state(false);
  pendingLine?: number;
  moving = $state(false);
  saving = $state(false);
  readTop = 0;
  sourceTop = 0;
  editor?: EditorState;
  history?: unknown;
  dirty = $derived(this.text !== this.saved);
  name = $derived(this.path?.split(/[\\/]/).pop() ?? "未命名 " + this.id);
  constructor(id: number, init: Partial<Snapshot> = {}) {
    this.id = id;
    this.text = init.text ?? "";
    this.path = init.path ?? null;
    this.editing = init.editing ?? !init.path;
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
      split: this.split,
      readTop: this.readTop,
      sourceTop: this.sourceTop,
      history: history ?? this.history,
    };
  }
}
