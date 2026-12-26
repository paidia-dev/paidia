// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Document text under LSP's content changes: what a server and the host
 * both keep (docs/protocol.md §4.2). Positions count UTF-16 code units,
 * LSP's default encoding.
 */
import { member } from "./freeze.ts";

export interface Position {
  line: number;
  character: number;
}

/** The text after LSP content changes (full or ranged, UTF-16 positions as LSP's default). */
export function applyChanges(
  text: string,
  changes: readonly { text: string; range?: { start: Position; end: Position } }[],
): string {
  let result = text;
  for (const change of changes) {
    if (!change.range) {
      result = change.text;
      continue;
    }
    const start = offsetAt(result, change.range.start);
    const end = offsetAt(result, change.range.end);
    result = result.slice(0, start) + change.text + result.slice(end);
  }
  return result;
}

/** Whether the `capabilities` a server answered `initialize` with ask for its changes as ranges (LSP's incremental sync). */
export function takesRanges(capabilities: unknown): boolean {
  const sync = member(capabilities, "textDocumentSync");
  return (typeof sync === "number" ? sync : member(sync, "change")) === 2;
}

/** The offset in `text` of a position, clamped to its line and to the text. */
export function offsetAt(text: string, pos: Position): number {
  let offset = 0;
  for (let line = 0; line < pos.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  const lineEnd = text.indexOf("\n", offset);
  return Math.min(offset + Math.max(0, pos.character), lineEnd < 0 ? text.length : lineEnd);
}

/** How a compiler counts the places of a text: LSP's own units, or bytes of UTF-8. */
export type TextUnit = "utf-16" | "utf-8";

/** How many bytes of UTF-8 a character takes that stands at `i`; half a pair alone counts as U+FFFD. */
const bytesAt = (text: string, i: number): number => {
  const point = text.codePointAt(i) as number;
  return point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
};

/** Where each line of a text starts, in both units. */
interface Lines {
  readonly text: string;
  readonly "utf-16": number[];
  readonly "utf-8": number[];
}

function linesOf(text: string): Lines {
  const lines: Lines = { text, "utf-16": [0], "utf-8": [0] };
  let bytes = 0;
  for (let i = 0; i < text.length; ) {
    const size = bytesAt(text, i);
    const breaks = text[i] === "\n";
    bytes += size;
    i += size === 4 ? 2 : 1;
    if (!breaks) continue;
    lines["utf-16"].push(i);
    lines["utf-8"].push(bytes);
  }
  return lines;
}

/** The lines of the last text asked about: a compiler's places come many at a time, of one text. */
let last: Lines | undefined;

/**
 * The position of an offset in `text`, the inverse of `offsetAt`: always LSP's, whose `character` counts
 * UTF-16 units. `unit` is what `offset` counts: `"utf-8"` for a compiler that counts bytes. An offset
 * inside a character's bytes is at its start, one past the end at the end. Only `\n` ends a line, as in
 * `offsetAt`: the `\r` before it belongs to the line. The places of one text after another are cheap,
 * as its lines are counted once.
 */
export function positionAt(
  text: string,
  offset: number,
  { unit = "utf-16" }: { unit?: TextUnit } = {},
): Position {
  if (last?.text !== text) last = linesOf(text);
  const starts = last[unit];
  let line = 0;
  for (let high = starts.length - 1; line < high; ) {
    const middle = (line + high + 1) >> 1;
    if ((starts[middle] as number) <= offset) line = middle;
    else high = middle - 1;
  }
  const start = last["utf-16"][line] as number;
  const beyond = Math.max(0, offset - (starts[line] as number));
  if (unit === "utf-16") return { line, character: Math.min(beyond, text.length - start) };
  let at = start;
  for (let left = beyond; at < text.length; ) {
    const size = bytesAt(text, at);
    left -= size;
    if (left < 0) break;
    at += size === 4 ? 2 : 1;
  }
  return { line, character: at - start };
}
