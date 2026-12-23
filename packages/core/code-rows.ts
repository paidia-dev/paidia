// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Code with its colouring as lines: the one loop that the view's drawn code, the fixed blocks and
 * the editor's block after the code share, so that they cannot differ by a character.
 */
import type { Token } from "./highlight.ts";

/**
 * The lines of `text`, each the pieces of it that `piece` makes: a token's text with its classes,
 * or the text between tokens with none. A piece never holds a line feed. Tokens that overlap an
 * earlier one are skipped.
 */
export function codeRows<T>(
  text: string,
  tokens: readonly Token[],
  piece: (text: string, classes?: string) => T,
): T[][] {
  const rows: T[][] = [[]];
  const add = (part: string, classes?: string) =>
    part.split("\n").forEach((line, i) => {
      if (i > 0) rows.push([]);
      if (line) (rows.at(-1) as T[]).push(piece(line, classes));
    });
  let at = 0;
  for (const token of tokens) {
    if (token.from < at) continue;
    add(text.slice(at, token.from));
    add(text.slice(token.from, token.to), token.classes);
    at = token.to;
  }
  add(text.slice(at));
  return rows;
}
