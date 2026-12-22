/**
 * Text changes as a host exchanges them with a shared document (docs/plan.md
 * D37): each replaces `from`–`to` of the text before the change set with
 * `insert`. A set is sorted and its ranges do not overlap, as CodeMirror's
 * `ChangeSet.iterChanges` gives them (`fromA`, `toA`). Offsets count UTF-16
 * code units, as JavaScript strings and CodeMirror do, in the text the model
 * holds: each of its line breaks is one `\n` (`lineFeeds`, D38).
 */
import { lineFeeds } from "./dedent.ts";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** Throws a RangeError unless `changes` is a valid set for a text of `length`. */
export function checkChanges(changes: readonly TextChange[], length: number): void {
  if (!Array.isArray(changes)) throw new RangeError("changes: expected an array");
  let end = 0;
  changes.forEach((c, i) => {
    const ok =
      c !== null &&
      typeof c === "object" &&
      Number.isInteger(c.from) &&
      Number.isInteger(c.to) &&
      typeof c.insert === "string";
    if (!ok) throw new RangeError(`changes[${i}]: expected { from, to, insert }`);
    if (c.from < end || c.to < c.from || c.to > length)
      throw new RangeError(
        `changes[${i}]: ${c.from}–${c.to} is out of order, overlaps, or is past the end (${length})`,
      );
    end = c.to;
  });
}

/** The text after `changes`. */
export function applyTextChanges(text: string, changes: readonly TextChange[]): string {
  checkChanges(changes, text.length);
  let out = "";
  let at = 0;
  for (const c of changes) {
    out += text.slice(at, c.from) + c.insert;
    at = c.to;
  }
  return out + text.slice(at);
}

/**
 * `changes` of `code`, a text with `\n` alone, so that they make `lineFeeds()` of the text they
 * would have made: an inserted `\r` that comes to stand before a `\n` is one line break with it.
 */
export function lineFeedChanges(code: string, changes: readonly TextChange[]): TextChange[] {
  checkChanges(changes, code.length);
  const made: TextChange[] = [];
  // From the last: what follows an insertion is the code after it, or the next one's text.
  let from = code.length;
  let next: string | undefined;
  for (const change of [...changes].reverse()) {
    const follows = change.to < from ? code[change.to] : next;
    const insert = follows === "\n" ? change.insert.replace(/\r$/, "") : change.insert;
    made.push({ ...change, insert: lineFeeds(insert) });
    from = change.from;
    next = change.insert[0] ?? follows;
  }
  return made.reverse();
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/**
 * The smallest single change from `before` to `after`: the text between their
 * common prefix and suffix, never splitting a surrogate pair. None if equal.
 */
export function diffText(before: string, after: string): TextChange[] {
  if (before === after) return [];
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--;
  let end = 0;
  while (
    end < max - start &&
    before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)
  )
    end++;
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) end--;
  return [{ from: start, to: before.length - end, insert: after.slice(start, after.length - end) }];
}

/** Where `q`, a place of the text before `changes` outside every change, is after them. */
function mapOut(changes: readonly TextChange[], q: number, end: boolean): number {
  let at = q;
  for (const c of changes) {
    // A change at `q` itself is inside the range `q` bounds: before it for a start, after it for an end.
    if (end ? c.from > q : c.to >= q) break;
    at += c.insert.length - (c.to - c.from);
  }
  return at;
}

/**
 * Where `p`, a place of the text after `changes`, was before them: a place inside a change's
 * inserted text widens to the change's start (`end` false) or end.
 */
function mapBack(changes: readonly TextChange[], p: number, end: boolean): number {
  let delta = 0;
  for (const c of changes) {
    const start = c.from + delta;
    if (p <= start) break;
    const stop = start + c.insert.length;
    if (p < stop) return end ? c.to : c.from;
    delta += c.insert.length - (c.to - c.from);
  }
  return p - delta;
}

/**
 * One set that does what `first`, then `second`, did, in the coordinates of the text before
 * `first`; `after` is the text after both. Each change of the result is a range of the old text
 * that either set touched, touching ranges merged, and the new text that stands there.
 */
export function composeChanges(
  first: readonly TextChange[],
  second: readonly TextChange[],
  after: string,
): TextChange[] {
  const ranges: [number, number][] = [
    ...first.map((c): [number, number] => [c.from, c.to]),
    ...second.map((c): [number, number] => [
      mapBack(first, c.from, false),
      mapBack(first, c.to, true),
    ]),
  ].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged: [number, number][] = [];
  for (const [from, to] of ranges) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged.map(([from, to]) => ({
    from,
    to,
    insert: after.slice(
      mapOut(second, mapOut(first, from, false), false),
      mapOut(second, mapOut(first, to, true), true),
    ),
  }));
}
