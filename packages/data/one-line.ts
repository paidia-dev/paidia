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
