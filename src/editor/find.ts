import { StateEffect } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { lowerBound, type Match } from "../commands/find";

const highlight = StateEffect.define<{ hits: Match[]; current: number }>();
const other = Decoration.mark({ class: "find-hit" });
const active = Decoration.mark({ class: "find-hit find-current" });

// Keep highlights out of editor history and out of the tab's serialized state.
export const findPlugin = ViewPlugin.fromClass(
  class {
    hits: Match[] = [];
    current = -1;
    decorations = Decoration.none;
    update(update: ViewUpdate) {
      let refresh = update.viewportChanged || update.docChanged;
      if (update.docChanged) this.hits = [];
      for (const tr of update.transactions)
        for (const effect of tr.effects) {
          if (effect.is(highlight)) {
            this.hits = effect.value.hits;
            this.current = effect.value.current;
            refresh = true;
          }
        }
      if (!refresh || (!this.hits.length && this.decorations === Decoration.none)) return;
      const marks = [];
      for (const { from, to } of update.view.visibleRanges) {
        const hits = this.hits;
        for (
          let i = lowerBound(hits.length, (j) => hits[j].to <= from);
          i < hits.length && hits[i].from < to;
          i++
        ) {
          const m = hits[i];
          marks.push(
            (i === this.current ? active : other).range(Math.max(m.from, from), Math.min(m.to, to)),
          );
        }
      }
      this.decorations = marks.length ? Decoration.set(marks) : Decoration.none;
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export function markMatches(view: EditorView, hits: Match[], current: number, move: boolean) {
  const hit = hits[current];
  const effect = highlight.of({ hits, current });
  if (move && hit) {
    view.dispatch({
      selection: { anchor: hit.to },
      effects: [effect, EditorView.scrollIntoView(hit.from, { y: "center" })],
    });
  } else view.dispatch({ effects: effect });
}
