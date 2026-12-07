/**
 * Folding by the server's ranges (docs/plan.md D94): Ctrl-Shift-[ folds the range that starts
 * on the cursor's line, Ctrl-Shift-] unfolds it, and a folded range shows as a small
 * placeholder that unfolds on a click. There is no gutter: a gutter that came with the server
 * would move the code (D106). The ranges are asked for after the text settles, and only the
 * reader's code folds; the hidden lines (setup, prelude) never do.
 *
 * A chunk of its own (`capable.ts`), which hands in CodeMirror and the session's modules (see
 * `highlights.ts`).
 */
import type { EditorState, Extension } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import type { FoldingRange } from "../queries/shape.ts";
import type { Deps } from "./capable.ts";

/** How long the text settles before the ranges are asked for again (ms). */
const SETTLE_MS = 500;

export const foldingExtension = ({
  cm,
  link: { linkOf, offsetOf, sessionSetup },
}: Deps): Extension => {
  const { StateEffect, StateField, ViewPlugin, codeFolding, foldKeymap, foldService, keymap } = cm;
  const setRanges = StateEffect.define<readonly FoldingRange[]>();

  /** The server's ranges for the text it last heard; lines are the document's. */
  const ranges = StateField.define<readonly FoldingRange[]>({
    create: () => [],
    update(value, tr) {
      for (const effect of tr.effects) if (effect.is(setRanges)) return effect.value;
      return value;
    },
  });

  /** The range that starts on the line at `lineStart`, as offsets to hide (the rest of the line, and the lines after it). */
  const foldAt = (state: EditorState, lineStart: number, lineEnd: number) => {
    const setup = state.facet(sessionSetup);
    if (!setup || lineStart < setup.codeStart) return null;
    const startLine = state.doc.lineAt(lineStart).number - 1;
    let best: { from: number; to: number } | undefined;
    for (const r of state.field(ranges)) {
      if (r.startLine !== startLine || r.endLine <= startLine || r.endLine >= state.doc.lines)
        continue;
      const from =
        r.startCharacter === undefined
          ? lineEnd
          : offsetOf(state.doc, {
              line: startLine,
              character: r.startCharacter,
            });
      const end = state.doc.line(r.endLine + 1);
      const to =
        r.endCharacter === undefined
          ? end.to
          : offsetOf(state.doc, { line: r.endLine, character: r.endCharacter });
      if (to > from && (!best || to > best.to)) best = { from, to };
    }
    return best ?? null;
  };

  class Asking {
    timer: ReturnType<typeof setTimeout> | undefined;
    readonly #view: EditorView;
    constructor(view: EditorView) {
      this.#view = view;
      this.#wait(50);
    }
    update(u: ViewUpdate): void {
      if (u.docChanged) this.#wait(SETTLE_MS);
    }
    destroy(): void {
      clearTimeout(this.timer);
    }
    #wait(ms: number): void {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.#ask().catch(() => {}), ms);
    }
    async #ask(): Promise<void> {
      const view = this.#view;
      const link = linkOf(view);
      if (!link?.session.capabilities.folding) return;
      const doc = view.state.doc;
      link.sync();
      const found = await link.session.foldingRanges();
      // The ranges are lines of the text the server heard: only the unchanged text can use them.
      if (view.state.doc !== doc) return;
      view.dispatch({ effects: setRanges.of(found) });
    }
  }

  return [
    ranges,
    codeFolding(),
    foldService.of(foldAt),
    ViewPlugin.fromClass(Asking),
    keymap.of(foldKeymap.filter((k) => k.key === "Ctrl-Shift-[" || k.key === "Ctrl-Shift-]")),
  ];
};
