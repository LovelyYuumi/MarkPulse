import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  drawSelection,
  highlightActiveLine,
  lineNumbers,
} from "@codemirror/view";
import {
  history,
  historyField,
  historyKeymap,
  defaultKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { loadLanguage } from "./languages";
import type { Language } from "../documents/format";

import { HighlightStyle, syntaxHighlighting, bracketMatching } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import type { Tab } from "../documents/tab.svelte";

const languageSlot = new Compartment();
const fields = { history: historyField };
const colors = HighlightStyle.define([
  { tag: [tags.keyword, tags.typeName, tags.tagName], color: "var(--accent)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--code)" },
  { tag: tags.heading, color: "var(--accent)", fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: [tags.link, tags.url], color: "var(--accent)", textDecoration: "underline" },
  { tag: [tags.monospace, tags.literal], color: "var(--code)" },
  { tag: [tags.quote, tags.comment, tags.meta], color: "var(--muted)" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
]);
const extensions = [
  lineNumbers(),
  history(),
  drawSelection(),
  highlightActiveLine(),
  bracketMatching(),
  EditorView.lineWrapping,
  languageSlot.of([]),
  syntaxHighlighting(colors),
  keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
  EditorView.contentAttributes.of({ "aria-label": "文档源码", spellcheck: "false" }),
];
export function serialize(tab: Tab) {
  return tab.editor?.toJSON(fields);
}
function editorState(tab: Tab) {
  const config = [
    ...extensions,
    EditorView.updateListener.of((update) => {
      tab.editor = update.state;
      if (!update.docChanged) return;
      // Reuse unchanged runs of the previous string for a small edit on a long document.
      if (update.startState.doc.length < 65536 || update.changes.length !== tab.text.length) {
        tab.text = update.state.doc.toString();
        return;
      }
      const parts: string[] = [];
      let cursor = 0;
      update.changes.iterChanges((from, to, _fromB, _toB, insert) => {
        parts.push(tab.text.slice(cursor, from), insert.toString());
        cursor = to;
      });
      parts.push(tab.text.slice(cursor));
      tab.text = parts.join("");
    }),
  ];
  const state =
    tab.editor ??
    (tab.history
      ? EditorState.fromJSON(tab.history, { extensions: config }, fields)
      : EditorState.create({ doc: tab.text, extensions: config }));
  tab.history = undefined;
  tab.editor = state;
  return state;
}

export function replaceDocument(tab: Tab, text: string) {
  const state = tab.view?.state ?? editorState(tab);
  if (text === state.doc.toString()) return;
  const transaction = state.update({
    changes: { from: 0, to: state.doc.length, insert: text },
    userEvent: "input.format",
  });
  if (tab.view) tab.view.dispatch(transaction);
  else {
    tab.editor = transaction.state;
    tab.text = text;
  }
}

export function mountEditor(parent: HTMLElement, tab: Tab) {
  const state = editorState(tab);
  const view = new EditorView({ parent, state });
  tab.view = view;
  view.scrollDOM.scrollTop = tab.sourceTop;
  if (!document.querySelector(".findbar,dialog[open]")) view.focus();
  let generation = 0;
  return {
    async setLanguage(language: Language) {
      const request = ++generation;
      const extension = await loadLanguage(language);
      if (request === generation) view.dispatch({ effects: languageSlot.reconfigure(extension) });
    },
    destroy() {
      generation++;
      tab.sourceTop = view.scrollDOM.scrollTop;
      if (tab.text === view.state.doc.toString()) tab.editor = view.state;
      if (tab.view === view) tab.view = undefined;
      view.destroy();
    },
  };
}
