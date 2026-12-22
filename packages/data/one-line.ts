// SPDX-License-Identifier: MIT OR Apache-2.0
/** How long a name taken from an output may be. */
const LONGEST = 300;

/**
 * Text of a program or a package as a name that a screen reader reads (docs/plan.md D115, D185): one
 * line of at most 300 characters, without U+202E, which would turn the letters after it.
 */
export function oneLine(text: string): string {
  const line = text.replaceAll("\u202e", "").replace(/\s+/g, " ").trim();
  // The cut leaves no half of a character that takes two units.
  return line.slice(0, LONGEST).replace(line.length > LONGEST ? /[\ud800-\udbff]$/ : "", "");
}
