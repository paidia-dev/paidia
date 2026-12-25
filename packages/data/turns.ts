// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Characters in code that make a reader see other code than what runs (docs/plan.md D242): those that
 * turn the order of the letters after them (`TURNS`). Code keeps them, since Arabic and Hebrew text
 * may hold them, and what draws a program's code draws each as a mark with its number; the decision
 * lists the places, and those that have none.
 */
import { TURNS } from "../protocol/turns.ts";

/** One of them. Global, for `replace()` and for the editor, which looks for each. */
export const TURN = /* @__PURE__ */ new RegExp(`[${TURNS}]`, "gu");

const PIECES = /* @__PURE__ */ new RegExp(`([${TURNS}])`, "u");

/** What a mark says: `U+202E`. */
export const turnName = (character: string): string =>
  `U+${character.charCodeAt(0).toString(16).toUpperCase()}`;

/** `text` in pieces: each such character is one of its own, with the `name` of its mark. */
export const turnPieces = (text: string): { readonly text: string; readonly name?: string }[] =>
  text
    .split(PIECES)
    .flatMap((piece, i) =>
      piece === "" ? [] : [i % 2 === 0 ? { text: piece } : { text: piece, name: turnName(piece) }],
    );

/** The marks in HTML: `html`, a code's text already escaped, with each such character in its `<bdi>`. */
export const turnsHtml = (html: string): string =>
  html.replace(
    TURN,
    (c) => `<bdi class="pg-turn" dir="ltr" data-pg-turn="${turnName(c)}">${c}</bdi>`,
  );
