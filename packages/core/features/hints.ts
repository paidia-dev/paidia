/**
 * The `hints` feature (docs/plan.md D172, D117): an exercise's hints, which the reader opens one
 * after the other, and its solution, which they may open at any time, from the page's `hints` and
 * `solution` (the element reads them from its `<template data-hint>`s and `<template data-solution>`).
 *
 * - **The page's words to the reader, never part of the program.** The feature contributes nothing to
 *   the document, a run's input or a request, and nothing here writes them to the store or a link.
 * - **What the reader opened** is in the snapshot (`hints`) and nowhere else: no event tells it, and
 *   nothing keeps it for the next visit. Other texts from the page start closed, and so does a
 *   Reset, whose undo opens them again (D171).
 *
 * The table loads it for a playground with hints or a solution; no other downloads it.
 */
import { lineFeeds } from "../dedent.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { HintsKeys, HintsState } from "../model/types.ts";

/** What `feature("hints")` gives. */
export interface HintsApi {
  /** Opens the next hint; `false` when none is left. */
  next(): boolean;
  /** Opens the solution, or closes it; nothing where the page wrote none. */
  showSolution(shown: boolean): void;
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
  install: (host: FeatureHost): HintsApi => {
    /** The options as last read, and the texts they gave. */
    let given: { hints?: unknown; solution?: unknown } = {};
    let texts: readonly string[] = [];
    let solution: string | undefined;
    /** What the reader opened: so many hints, and the solution. */
    let opened = 0;
    let open = false;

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
      if (other !== solution) open = false;
      solution = other;
    };
    const state = (): HintsState | undefined => {
      read();
      if (texts.length === 0 && solution === undefined) return undefined;
      return {
        shown: texts.slice(0, opened),
        left: texts.length - opened,
        solution: solution === undefined ? undefined : { text: solution, shown: open, used: false },
      };
    };
    const slice = host.slice<HintsKeys>({ hints: undefined }, () => ({ hints: state() }));
    const show = (count: number, shown: boolean): void => {
      opened = count;
      open = shown;
      slice.set({});
    };

    host.onReset(() => {
      if (opened === 0 && !open) return undefined;
      const was = { texts, solution, opened, open };
      show(0, false);
      return () => {
        read();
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
    };
  },
});
