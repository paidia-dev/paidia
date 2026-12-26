/**
 * The conformance kit's check of a change as a range (docs/protocol.md §4.2). A worker whose answer to
 * `initialize` asks for incremental sync is told an edit as the range it replaces and the new text of that
 * range alone. One that takes this for the whole text runs, or checks, a piece of the program.
 *
 * The kit opens a document with a piece of its code left out and puts the piece in with one change: the
 * worker then gives the same as for the whole text. A worker that did not ask gets the whole text, as from a page.
 */
import type { Range } from "../../protocol/index.ts";
import { positionAt } from "../../protocol/text.ts";

export interface PieceLeftOut {
  /** The text without the piece. */
  readonly before: string;
  /** The change that puts it in. */
  readonly change: { readonly range: Range; readonly text: string };
}

/** `text` with the middle of its code, from `start` to `end`, left out. None if the code is too short. */
export function withoutMiddle(
  text: string,
  start = 0,
  end: number = text.length,
): PieceLeftOut | undefined {
  /** The offset after `share` of the code: inside no character, and not between `\r` and `\n`. */
  const at = (share: number) => {
    let offset = start + Math.floor((end - start) * share);
    while (offset > start && /[\r\uD800-\uDBFF]/.test(text.charAt(offset - 1))) offset--;
    return offset;
  };
  const [from, to] = [at(1 / 3), at(2 / 3)];
  if (from === start || from === to) return undefined;
  const before = text.slice(0, from) + text.slice(to);
  const place = positionAt(before, from);
  return { before, change: { range: { start: place, end: place }, text: text.slice(from, to) } };
}
