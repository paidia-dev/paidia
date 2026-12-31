/**
 * Document highlights (docs/plan.md D94): while the cursor rests on a name, the places that read
 * it and the places that write it have a ring (`--pg-highlight-read`, `--pg-highlight-write`).
 * Typing or moving the cursor clears them; they are asked for again once the cursor rests. Code that
 * the reader has not turned to shows no cursor, and so no rings.
 * Part of the chunk `capable.ts`.
 */
import { type Extension, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { positionAt } from "./code.ts";
import { linkOf } from "./link.ts";

/** How long the cursor rests before the server is asked (ms). */
const REST_MS = 250;

const setHighlights = StateEffect.define<DecorationSet>();

const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setHighlights)) return effect.value;
    return tr.docChanged || tr.selection ? Decoration.none : value;
  },
  provide: (f) => EditorView.decorations.from(f),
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
    if (u.selectionSet || u.docChanged || (u.focusChanged && u.view.hasFocus)) this.#wait();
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
    if (!view.hasFocus || !link?.session.capabilities.highlight || !main.empty) return;
    const state = view.state;
    const version = link.sync();
    const signal = link.question("highlights");
    const found = await link.session.highlights(positionAt(state.doc, main.head), { signal });
    // The cursor moved or the text changed while the server thought: the answer is for another place.
    if (signal.aborted) return;
    if (view.state.doc !== state.doc || view.state.selection.main.head !== main.head) return;
    const builder = new RangeSetBuilder<Decoration>();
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

export const highlightExtension: Extension = [field, ViewPlugin.fromClass(Resting)];
