// SPDX-License-Identifier: MIT OR Apache-2.0
/** How long a name taken from an output may be. */
const LONGEST = 300;

/** The marks that turn the text's direction (U+200E, U+200F, U+061C, U+202A to U+202E, U+2066 to U+2069), and controls. */
const TURNS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\p{Cc}]/gu;

/**
 * Text of a program or a package as a name that a screen reader reads (docs/plan.md D115, D185): one
 * line of at most 300 characters, without the marks that turn the direction of the letters after
 * them and without control characters.
 */
export function oneLine(text: string): string {
  const line = text.replace(/\s+/g, " ").replace(TURNS, "").trim();
  // The cut leaves no half of a character that takes two units.
  return line.slice(0, LONGEST).replace(line.length > LONGEST ? /[\ud800-\udbff]$/ : "", "");
}
