/**
 * Where the notation of `markers` points in the code as it is now (docs/plan.md D261), for
 * `feature("marks").mark("{2-3}")` and the `mark` control. A word or a regular expression is looked for in the code. A
 * line number is a line of the page's own text: the reader edits that text, and "the loop" stays the
 * loop whatever they write above or around it. A chunk of its own, loaded by the first that names places so.
 */
import { type Marker, parseFence, resolveMarkers } from "../../data/fence.ts";
import { diffLines } from "../diff.ts";

/** A piece of the code, as offsets, and its line (from 0). */
export interface Place {
  readonly from: number;
  readonly to: number;
  readonly line: number;
}

/** What a line has besides spaces and punctuation: `}` stands in every program. */
const SAYS = /[^\s\p{P}]/u;
/** The words of a line, and each other character. */
const pieces = (line: string): readonly string[] =>
  line.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

/** Whether the lines have more than half of their pieces in common. */
function alike(a: readonly string[], b: readonly string[]): boolean {
  const rest = [...b];
  let common = 0;
  for (const piece of a) {
    const at = rest.indexOf(piece);
    if (at < 0) continue;
    rest.splice(at, 1);
    common++;
  }
  return 4 * common > a.length + b.length;
}

/** How many of the lines that went are held against one that came: the work stays small where much was replaced. */
const NEAR = 30;

/**
 * Where each line of the text `original` is in `code`, both from 1, whatever the spaces around it: a line
 * that was changed too, if it is still like the one that went. None if no line is left that says
 * something: `code` is another program.
 */
function linesNow(original: string, code: string): ReadonlyMap<number, number> {
  const lines = (text: string) => text.split("\n").map((line) => line.trim());
  const found = new Map<number, number>();
  let went: { line: number; has: readonly string[] }[] = [];
  let kept = false;
  for (const { kind, a = 0, b = 0, text } of diffLines(lines(original), lines(code)).lines) {
    if (kind === "del") went.push({ line: a, has: pieces(text) });
    else if (kind === "same") {
      found.set(a, b);
      went = [];
      kept ||= SAYS.test(text);
    } else {
      const has = pieces(text);
      const at = went.slice(0, NEAR).findIndex((was) => alike(was.has, has));
      const [was] = went.splice(0, at + 1).slice(-1);
      if (was) found.set(was.line, b);
    }
  }
  return kept ? found : new Map();
}

/** The last answer of `linesNow`: the controls of one playground ask for the same texts, at each change. */
let last: { original: string; code: string; lines: ReadonlyMap<number, number> } | undefined;

/**
 * The places that `markers` names in `code`, in its order, of a page whose own text is `original`: one for each
 * line, without the spaces around it, and one for each word found. What the notation says beside a place
 * (`ins`, `del`, a label) counts for nothing here.
 */
export function placesOf(markers: string, original: string, code: string): Place[] {
  if (last?.original !== original || last.code !== code)
    last = { original, code, lines: linesNow(original, code) };
  const now = [...last.lines];
  let next = 0;
  const lines = code.split("\n").map((text) => {
    const start = next;
    next += text.length + 1;
    return { text, start };
  });
  const places: Place[] = [];
  const isRange = (marker: Marker) => "lines" in marker;
  const all = parseFence(markers, { regex: true }).markers;
  for (const { from, to } of resolveMarkers(original, all.filter(isRange)).lines) {
    const inside = now.filter(([line]) => line >= from && line <= to);
    const [first, end] = [inside[0]?.[1] ?? 1, inside.at(-1)?.[1] ?? 0];
    for (const [i, { text, start }] of lines.slice(first - 1, end).entries()) {
      const at = text.length - text.trimStart().length;
      const to = text.trimEnd().length;
      if (at < to) places.push({ from: start + at, to: start + to, line: first - 1 + i });
    }
  }
  const words = resolveMarkers(
    code,
    all.filter((marker) => !isRange(marker)),
  ).words;
  for (const { line, start, end } of words) {
    const from = lines[line - 1]?.start ?? 0;
    places.push({ from: from + start, to: from + end, line: line - 1 });
  }
  return places.sort((a, b) => a.from - b.from || a.to - b.to);
}
