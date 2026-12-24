// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the words of `toolbar` name (docs/plan.md D228): a control's name puts it there, `default` stands for
 * the stock toolbar's, `-name` leaves one out, and `none` alone leaves out every one. A list that
 * only leaves out starts from the stock toolbar.
 */

/** The controls of the stock toolbar, in order. */
export const STOCK_TOOLBAR: readonly string[] = Object.freeze(["run", "stop", "reset"]);
/** On a playground with the page's tests (D193). */
export const TESTS_TOOLBAR: readonly string[] = Object.freeze(["run", "check", "stop", "reset"]);

/** The controls that `words` name, once each, where `stock` is what the toolbar has by itself. */
export function toolbarNames(
  words: readonly string[] | undefined,
  stock: readonly string[],
): readonly string[] {
  if (!words || words.length === 0) return stock;
  const out = new Set(words.filter((word) => word.startsWith("-")).map((word) => word.slice(1)));
  const named = words.filter((word) => !word.startsWith("-") && word !== "none");
  const from = named.length > 0 || words.includes("none") ? named : ["default"];
  const names = from.flatMap((word) => (word === "default" ? stock : [word]));
  return [...new Set(names)].filter((name) => !out.has(name));
}

/** Whether `words` say where an exercise's Hint and Solution stand, and so leave out their row (D172). */
export const placesHelp = (words: readonly string[] = []): boolean =>
  words.some((word) => /^(?:-?(?:hint|solution)|none)$/.test(word));
