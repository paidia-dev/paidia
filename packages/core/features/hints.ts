/**
 * The `hints` feature (docs/plan.md D172, D117): an exercise's hints, which the reader opens one
 * after the other, and its solution, which they may open at any time, from the page's `hints` and
 * `solution` (the element reads them from its `<template data-hint>`s and `<template data-solution>`).
 *
 * - **The page's words to the reader, never part of the program.** The feature contributes nothing to
 *   the document, a run's input or a request, and nothing here writes them to the store or a link.
 *   The solution becomes the code only when the reader asks for it (`useSolution`).
 * - **There is a way back from the solution** (`undoSolution`) until the code changes again, on every
 *   rung: what the solution replaced is kept beside it, in memory only.
 * - **What the reader opened** is in the snapshot (`hints`) and nowhere else: no event tells it, and
 *   nothing keeps it for the next visit. Other texts from the page start closed, and so does a
 *   Reset, whose undo opens them again (D171).
 *
 * The table loads it for a playground with hints or a solution; no other downloads it.
 */
import type { By } from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import { lineFeeds } from "../dedent.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { HintsKeys, HintsState } from "../model/types.ts";

/** What `feature("hints")` gives. */
export interface HintsApi {
  /** Opens the next hint; `false` when none is left. */
  next(): boolean;
  /** Opens the solution, or closes it; nothing where the page wrote none. */
  showSolution(shown: boolean): void;
  /**
   * Makes the solution the code, as one undo step. Whose the document is stays as it was: a
   * foreign one stays foreign (D115). A store keeps what the reader wrote before, until they edit
   * the solution. `by`: the reader's press, whose change the page hears as theirs
   * (`playground-change`). `false` where there is none, or the playground is read-only.
   */
  useSolution(options?: { by?: By }): boolean;
  /**
   * Puts back what the solution replaced, with whose it was, while `snapshot.hints.solution.used`.
   * `false` when there is nothing to put back.
   */
  undoSolution(options?: { by?: By }): boolean;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    hints: HintsApi;
  }
}

/** A text of the page's as the model has its texts (D38); none for an empty one, or for what is no text. */
const textOf = (given: unknown): string | undefined =>
  typeof given === "string" && given.trim() !== "" ? lineFeeds(given) : undefined;

export const hints = coreFeature({
  name: "hints",
  install: (host: FeatureHost, core: CorePort): HintsApi => {
    /** The options as last read, and the texts they gave. */
    let given: { hints?: unknown; solution?: unknown } = {};
    let texts: readonly string[] = [];
    let solution: string | undefined;
    /** What the reader opened: so many hints, and the solution. */
    let opened = 0;
    let open = false;
    /** Puts back what the solution replaced, while the code is that solution as it was put there. */
    let back: ReturnType<CorePort["replace"]>;
    /** What `back` was before the code last changed: an undone Reset brings it back too. */
    let backBefore: typeof back;
    host.document.onCode(() => {
      backBefore = back;
      back = undefined;
    });

    /** Reads the options again: another text closes what was open of the old ones. */
    const read = (): void => {
      const now = host.options();
      if (now.hints === given.hints && now.solution === given.solution) return;
      given = { hints: now.hints, solution: now.solution };
      const next = (Array.isArray(now.hints) ? now.hints : []).flatMap((h) => textOf(h) ?? []);
      if (next.length !== texts.length || next.some((text, i) => text !== texts[i])) {
        texts = next;
        opened = 0;
      }
      const other = textOf(now.solution);
      if (other !== solution) {
        open = false;
        back = undefined;
      }
      solution = other;
    };
    const state = (): HintsState | undefined => {
      read();
      if (texts.length === 0 && solution === undefined) return undefined;
      return {
        shown: texts.slice(0, opened),
        left: texts.length - opened,
        solution:
          solution === undefined
            ? undefined
            : { text: solution, shown: open, used: back !== undefined },
      };
    };
    const slice = host.slice<HintsKeys>({ hints: undefined }, () => ({ hints: state() }));
    const show = (count: number, shown: boolean): void => {
      opened = count;
      open = shown;
      slice.set({});
    };

    host.onReset(() => {
      if (opened === 0 && !open && !backBefore) return undefined;
      const was = { texts, solution, opened, open, back: backBefore };
      show(0, false);
      return () => {
        read();
        if (solution === was.solution && host.model.code === solution) back = was.back;
        // Of texts the page has changed since, nothing was open; what was opened since stays.
        show(
          texts === was.texts ? Math.max(opened, was.opened) : opened,
          open || (was.open && solution === was.solution),
        );
      };
    });

    return {
      next() {
        read();
        if (opened >= texts.length) return false;
        show(opened + 1, open);
        return true;
      },
      showSolution(shown) {
        read();
        if (solution !== undefined && shown !== open) show(opened, shown);
      },
      useSolution(options = {}) {
        read();
        if (solution === undefined) return false;
        if (host.model.code === solution) return true;
        // An edit that still waits to be saved is saved first: this is no edit, and saves nothing.
        void host.model.installed("storage")?.flush();
        back = core.replace(solution, own(options).by);
        slice.set({});
        return back !== undefined;
      },
      undoSolution(options = {}) {
        read();
        return back?.(own(options).by) ?? false;
      },
    };
  },
});
