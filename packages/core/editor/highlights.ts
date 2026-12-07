/**
 * Document highlights (docs/plan.md D94): while the cursor rests on a name, the places that read
 * it and the places that write it are marked (`--pg-highlight-read`, `--pg-highlight-write`).
 * Typing or moving the cursor clears them; they are asked for again once the cursor rests.
 *
 * A chunk of its own (`capable.ts`): it imports no CodeMirror and none of the session's modules,
 * which the editor's chunks hold; `capable` hands them in, so that the build splits no chunk
 * off that two of them would need.
 */
import type { Decoration as Deco, DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import type { Deps } from "./capable.ts";

/** How long the cursor rests before the server is asked (ms). */
const REST_MS = 250;

export const highlightExtension = ({ cm, link: { linkOf, positionOf } }: Deps): Extension => {
  const { Decoration, EditorView: View, RangeSetBuilder, StateEffect, StateField, ViewPlugin } = cm;
  const setHighlights = StateEffect.define<DecorationSet>();

  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(value, tr) {
      for (const effect of tr.effects) if (effect.is(setHighlights)) return effect.value;
      return tr.docChanged || tr.selection ? Decoration.none : value;
    },
    provide: (f) => View.decorations.from(f),
  });

  const read = Decoration.mark({ class: "pg-highlight-read" });
  const write = Decoration.mark({ class: "pg-highlight-write" });

  class Resting {
    timer: ReturnType<typeof setTimeout> | undefined;
    readonly #view: EditorView;
    constructor(view: EditorView) {
      this.#view = view;
      this.#wait();
    }
    update(u: ViewUpdate): void {
      if (u.selectionSet || u.docChanged) this.#wait();
    }
    destroy(): void {
      clearTimeout(this.timer);
    }
    #wait(): void {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.#ask().catch(() => {}), REST_MS);
    }
    async #ask(): Promise<void> {
      const view = this.#view;
      const link = linkOf(view);
      const main = view.state.selection.main;
      if (!link?.session.capabilities.highlight || !main.empty) return;
      const state = view.state;
      const version = link.sync();
      const found = await link.session.highlights(positionOf(state.doc, main.head));
      // The cursor moved or the text changed while the server thought: the answer is for another place.
      if (view.state.doc !== state.doc || view.state.selection.main.head !== main.head) return;
      const builder = new RangeSetBuilder<Deco>();
      const places = found
        .flatMap((h) => {
          const from = link.place(version, h.range.start, 1);
          const to = link.place(version, h.range.end, -1);
          return from === null || to === null || from >= to || to > state.doc.length
            ? []
            : [{ from, to, kind: h.kind }];
        })
        .sort((a, b) => a.from - b.from || a.to - b.to);
      for (const p of places) builder.add(p.from, p.to, p.kind === "write" ? write : read);
      view.dispatch({ effects: setHighlights.of(builder.finish()) });
    }
  }

  return [field, ViewPlugin.fromClass(Resting)];
};
