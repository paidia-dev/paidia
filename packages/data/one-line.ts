// SPDX-License-Identifier: MIT OR Apache-2.0
import { TURN } from "./turns.ts";

/** How long a name taken from an output may be. */
const LONGEST = 300;

/** The marks of a letter's own direction (U+200E, U+200F, U+061C), and controls. */
const MARKS = /[\u200e\u200f\u061c\p{Cc}]/gu;

/**
 * Text of a program or a package as a name that a screen reader reads (docs/plan.md D115, D185): one
 * line of at most 300 characters, without the marks that turn the direction of the letters after
 * them and without control characters.
 */
export function oneLine(text: string): string {
  const line = text.replace(/\s+/g, " ").replace(TURN, "").replace(MARKS, "").trim();
  // The cut leaves no half of a character that takes two units.
  return line.slice(0, LONGEST).replace(line.length > LONGEST ? /[\ud800-\udbff]$/ : "", "");
}

/** How many lines of a text a screen reader gets one by one. */
const LINES = 500;

/**
 * What an item's `text` says beside its picture, for a screen reader (docs/plan.md D185): line by line, without
 * what the reader has heard already. That is each line with which the picture's `name` goes on, be it with a
 * full stop, and, where the `labels` of its areas say all but one of the others, those lines: some of them
 * alone would leave holes in the text. After the first 500 the rest is one line, so that a foreign text cannot
 * fill the page with nodes.
 */
export function linesBeside(name: string, text = "", labels: readonly string[] = []): string[] {
  const flat = (line: string) => line.replace(/\s+/g, " ").trim().replace(/[.…]$/, "");
  let named = flat(name);
  const unnamed = text.split("\n").filter((line) => {
    const said = flat(line);
    const rest = named.slice(said.length);
    // The whole line, not the beginning of a word.
    if (!said || !named.startsWith(said) || /^[\p{L}\p{N}]/u.test(rest)) return said !== "";
    named = rest.replace(/^[\s.,:;]+/, "");
    return false;
  });
  const areas = new Set(labels.map(flat));
  const unsaid = unnamed.filter((line) => !areas.has(flat(line)));
  const lines = unsaid.length < 2 ? unsaid : unnamed;
  return lines.length > LINES ? [...lines.slice(0, LINES), lines.slice(LINES).join(" ")] : lines;
}
