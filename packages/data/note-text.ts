// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the static view and a mounted playground share of the authors' notes (docs/plan.md D206):
 * their numbers, and their texts as a list with no Markdown renderer, for a page with no script and
 * for paper.
 */
import type { ShownPart } from "./attributes.ts";

/** A note and its number, from 1. */
export interface NoteOrder<T> {
  readonly note: T;
  readonly n: number;
}

/** Where the notes of a part stand among all: the prelude's first, then the code's. */
const ORDER = (part: ShownPart | undefined): number =>
  part === "prelude" ? 0 : part === undefined ? 1 : 2;

/** The notes in reading order, numbered: by their part, then by their line. */
export const numbered = <
  T extends { readonly line: number; readonly part?: ShownPart | undefined },
>(
  notes: readonly T[],
): NoteOrder<T>[] =>
  [...notes]
    .sort((a, b) => ORDER(a.part) - ORDER(b.part) || a.line - b.line)
    .map((note, i) => ({ note, n: i + 1 }));

/** A piece of a note's text; `code`: it stood between backticks. */
export interface NotePiece {
  readonly text: string;
  readonly code: boolean;
}

/**
 * A note's text without a renderer: its paragraphs, each in pieces of words and of code. The rest of
 * its Markdown stays as its author wrote it.
 */
export const notePieces = (text: string): NotePiece[][] =>
  text
    .split(/\n(?:[ \t]*\n)+/)
    .filter((paragraph) => paragraph.trim() !== "")
    .map((paragraph) => {
      const pieces = paragraph.split("`");
      // A backtick that nothing closes is a character.
      const open = pieces.length % 2 === 0 ? pieces.pop() : undefined;
      if (open !== undefined) pieces.push(`${pieces.pop()}\`${open}`);
      return pieces.map((piece, i) => ({ text: piece, code: i % 2 === 1 }));
    });
