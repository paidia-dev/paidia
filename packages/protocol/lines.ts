// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * How many lines a program printed. The sandbox frame counts them too, so this module imports none: what a bundler
 * cannot tell to be unused would be in the frame's script (docs/plan.md D6).
 */

/** The kinds whose `data` has a `text` that is drawn as it is. */
const HAS_TEXT: ReadonlySet<unknown> = /* @__PURE__ */ new Set([
  "text/x-ansi",
  "application/vnd.playground.code+json",
]);

/**
 * How many lines end in the texts of `items`, which nothing has checked: what a program prints, a
 * `code` item's text, and the `text` that stands for an item of any kind. No other data counts.
 */
export function linesIn(items: readonly unknown[]): number {
  let lines = 0;
  const count = (text: unknown) => {
    if (typeof text !== "string") return;
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) lines++;
  };
  for (const item of items) {
    const { kind, data, text } = Object(item) as Record<string, unknown>;
    if (kind === "text/plain") count(data);
    else if (HAS_TEXT.has(kind)) count((Object(data) as { text?: unknown }).text);
    count(text);
  }
  return lines;
}
