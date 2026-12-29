/**
 * Which steps of CodeMirror's undo history may bring back what it held at a mark (docs/plan.md
 * D115): the model marks the history when other text took a foreign one's place, and the reader's
 * later undo of their own typing stays theirs. And what a step says of the code before it and after it
 * (`HistoryNote`, D263), which moves with the history.
 */
import { invertedEffects, redoDepth, undoDepth } from "@codemirror/commands";
import { type EditorState, StateEffect, type Transaction } from "@codemirror/state";
import type { HistoryNote } from "../editor.ts";

const noted = StateEffect.define<HistoryNote>();

/** The effects of a change that `note` is about. */
export const noting = (note: HistoryNote | undefined): StateEffect<HistoryNote>[] =>
  note ? [noted.of(note)] : [];

/** The note of a change, of its Undo the other way round. */
export const noteOf = (tr: Transaction): HistoryNote | undefined =>
  tr.effects.find((effect) => effect.is(noted))?.value;

/** Keeps the note of each step in the history. */
export const historyNotes = invertedEffects.of((tr) => {
  const note = noteOf(tr);
  return noting(note && { before: note.after, after: note.before });
});

export interface HistoryMark {
  /** All that the history of `state` holds now, to undo and to redo, is from before the mark. */
  set(state: EditorState): void;
  /**
   * Follows a transaction (each one, in order), and says whether it is a step that may have brought
   * back something from before the mark. Where the depth does not tell, it says so.
   */
  crossed(tr: Transaction): boolean;
}

/**
 * A mark at the start of a new history. It counts, for each side, how many events at most are from
 * before it. They lie under the later ones, so a step that leaves at least as many took a later
 * one. Whatever drops an event (a long history drops its oldest, a change from outside empties one)
 * leaves the count too high, never too low; typing that CodeMirror adds to the event under the mark
 * is counted with it.
 */
export function historyMark(): HistoryMark {
  let back = 0;
  let forth = 0;
  return {
    set(state) {
      back = undoDepth(state);
      forth = redoDepth(state);
    },
    crossed(tr) {
      const undone = tr.isUserEvent("undo");
      const step = undone || tr.isUserEvent("redo");
      const depth = undone ? undoDepth : redoDepth;
      const left = depth(tr.state);
      // A step that takes nothing off is of another history than CodeMirror's: it may bring anything.
      const later = left < depth(tr.startState) && left >= (undone ? back : forth);
      back = Math.min(back, undoDepth(tr.state));
      forth = Math.min(forth, redoDepth(tr.state));
      return step && !later;
    },
  };
}
