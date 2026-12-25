// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * How a run's items are cut: a text too long for one message into pieces, and the items past the most a
 * run may send at that bound, between lines (docs/protocol.md §4.5, docs/plan.md D233).
 */
import { type Item, linesIn, MAX_MESSAGE_LENGTH, openEscapeAt, sgrAt } from "../protocol/index.ts";

/** What a run may still send, counted as the host counts it (docs/protocol.md §4.5). */
export interface Left {
  items: number;
  lines: number;
  length: number;
}

/** Whether a run may still send `items` in a message of `length`. */
export const within = (left: Left, items: readonly Item[], length: number): boolean =>
  items.length <= left.items && length <= left.length && linesIn(items) <= left.lines;

/** The text of an item that may be cut in two: a text or ANSI item that only appends. */
function textOf(item: Item): string | undefined {
  const { kind, op = "append", id, ref, actions } = item;
  if (kind !== "text/plain" && kind !== "text/x-ansi") return undefined;
  if (op !== "append" || id !== undefined || ref !== undefined || actions !== undefined)
    return undefined;
  const data = item.data as string | { text: string };
  return typeof data === "string" ? data : data.text;
}

/** The item with another text. */
const withText = (item: Item, text: string): Item => ({
  ...item,
  data: typeof item.data === "string" ? text : { ...(item.data as object), text },
});

/**
 * The longest text of one piece of a text or ANSI item that is cut to fit messages: a character
 * takes at most 6 in JSON (`\u001f`), so a piece, the style it starts with and its message's frame
 * stay within `MAX_MESSAGE_LENGTH`.
 */
const PIECE_LENGTH = MAX_MESSAGE_LENGTH / 8;

/**
 * An item as the pieces it is sent in: itself, or, for a text or ANSI item with a longer text than
 * `PIECE_LENGTH` that only appends (no `id`, `ref` or `actions`), its text cut between code points.
 * An ANSI cut moves before an escape sequence it would split, and each later piece
 * starts with the style in force at its cut (`sgrAt`): an older host draws each from the default,
 * in a block of its own, and so does any host an item with a `source`. The pieces of an ANSI item
 * that only prints are one item again on the page (`applyItems`).
 */
export function pieces(item: Item): Item[] {
  const ansi = item.kind === "text/x-ansi";
  const text = textOf(item);
  if (text === undefined || text.length <= PIECE_LENGTH) return [item];
  const out: Item[] = [];
  let carry = "";
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + PIECE_LENGTH, text.length);
    if (end < text.length) {
      // A surrogate pair stays whole, and so does an escape sequence (an OSC 8 link's long URL).
      const code = text.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end -= 1;
      const open = ansi ? openEscapeAt(text.slice(at, end)) : -1;
      if (open > 0) end = at + open;
    }
    const part = carry + text.slice(at, end);
    out.push(withText(item, part));
    if (ansi) carry = sgrAt(part);
    at = end;
  }
  return out;
}

/** Ends every style of an ANSI text. */
const RESET = "\u001b[0m";

/**
 * The item cut between lines: at most `lines` of them, in at most `length` characters of JSON. Undefined
 * if it is none that is cut, or not one line fits. The style in force at the cut ends there, and the rest
 * starts with it.
 */
function cut(item: Item, lines: number, length: number): [Item, Item] | undefined {
  const text = item.text === undefined ? textOf(item) : undefined;
  if (text === undefined) return undefined;
  let end = 0;
  for (let line = 0; line < lines; line++) {
    const next = text.indexOf("\n", end) + 1;
    if (next === 0) break;
    end = next;
  }
  const ansi = item.kind === "text/x-ansi";
  while (end > 0) {
    const size = JSON.stringify(withText(item, text.slice(0, end) + RESET)).length;
    const open = ansi ? openEscapeAt(text.slice(0, end)) : -1;
    if (size <= length && open < 0) break;
    // In proportion, and always less: then back to the end of a line.
    const most = open < 0 ? Math.floor((end * Math.max(length, 0)) / size) : open;
    end = text.lastIndexOf("\n", Math.min(most, end - 1) - 1) + 1;
    if (most <= 0) end = 0;
  }
  if (end === 0) return undefined;
  const style = ansi ? sgrAt(text.slice(0, end)) : "";
  return [
    withText(item, text.slice(0, end) + (style && RESET)),
    withText(item, style + text.slice(end)),
  ];
}

/**
 * `items` cut where they go past what a run may still send: those that it may, and the rest. `frame` is
 * the length of a message without its items; each item is counted with one of its own, so a little
 * less may be sent than the host would take.
 */
export function cutAt(left: Left, items: readonly Item[], frame: number): [Item[], Item[]] {
  const all = items.flatMap(pieces);
  let { items: count, lines, length } = left;
  for (const [i, item] of all.entries()) {
    const its = linesIn([item]);
    const size = frame + JSON.stringify(item).length + 1;
    count -= 1;
    if (count >= 0 && its <= lines && size <= length) {
      lines -= its;
      length -= size;
      continue;
    }
    const [some, rest] = (count >= 0 && cut(item, lines, length - frame - 1)) || [undefined, item];
    return [
      [...all.slice(0, i), ...(some ? [some] : [])],
      [rest, ...all.slice(i + 1)],
    ];
  }
  return [all, []];
}
