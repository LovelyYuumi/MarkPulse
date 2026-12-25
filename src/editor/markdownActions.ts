import { EditorView, keymap } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

function toggleWrap(view: EditorView, marker: string) {
  const { state } = view;
  const len = marker.length;
  const tr = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    const before = state.sliceDoc(Math.max(0, range.from - len), range.from);
    const after = state.sliceDoc(range.to, Math.min(state.doc.length, range.to + len));
    if (before === marker && after === marker) {
      return {
        changes: [
          { from: range.from - len, to: range.from, insert: "" },
          { from: range.to, to: range.to + len, insert: "" },
        ],
        range: {
          anchor: range.from - len,
          head: range.to - len,
        } as unknown as typeof range,
      };
    }
    if (selected.length >= len * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
      const inner = selected.slice(len, -len);
      return {
        changes: { from: range.from, to: range.to, insert: inner },
        range: {
          anchor: range.from,
          head: range.from + inner.length,
        } as unknown as typeof range,
      };
    }
    const inserted = marker + selected + marker;
    return {
      changes: { from: range.from, to: range.to, insert: inserted },
      range: {
        anchor: range.from + len,
        head: range.from + len + selected.length,
      } as unknown as typeof range,
    };
  });
  view.dispatch(state.update(tr, { userEvent: "input.format" }));
  return true;
}

function insertLink(view: EditorView) {
  const { state } = view;
  const main = state.selection.main;
  const selected = state.sliceDoc(main.from, main.to);
  if (selected) {
    const inserted = `[${selected}](url)`;
    view.dispatch({
      changes: { from: main.from, to: main.to, insert: inserted },
      selection: {
        anchor: main.from + selected.length + 3,
        head: main.from + selected.length + 6,
      },
      userEvent: "input.format",
    });
  } else {
    view.dispatch({
      changes: { from: main.from, to: main.to, insert: "[](url)" },
      selection: { anchor: main.from + 1 },
      userEvent: "input.format",
    });
  }
  return true;
}

export function markdownEditingExtensions(): Extension[] {
  return [
    keymap.of([
      { key: "Mod-b", run: (view) => toggleWrap(view, "**") },
      { key: "Mod-i", run: (view) => toggleWrap(view, "*") },
      { key: "Mod-Shift-x", run: (view) => toggleWrap(view, "~~") },
      { key: "Mod-Shift-c", run: (view) => toggleWrap(view, "`") },
      { key: "Mod-k", run: insertLink },
    ]),
    EditorView.domEventHandlers({
      paste(event, view) {
        const text = event.clipboardData?.getData("text/plain")?.trim() ?? "";
        if (!/^https?:\/\/\S+$/i.test(text)) return false;
        const { from, to } = view.state.selection.main;
        if (from === to) return false;
        const selected = view.state.sliceDoc(from, to);
        if (selected.includes("\n") || /^https?:\/\/\S+$/i.test(selected.trim())) return false;
        event.preventDefault();
        const inserted = `[${selected}](${text})`;
        view.dispatch({
          changes: { from, to, insert: inserted },
          selection: { anchor: from + inserted.length },
          userEvent: "input.paste",
        });
        return true;
      },
    }),
  ];
}
