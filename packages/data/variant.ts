// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which of a package's variants a site lets run (docs/plan.md D160): the value of
 * `configure({ variants })` for a language, of a playground's `variant` option and of the
 * element's `variant` attribute. It only leaves variants out: the package's order, and what each
 * requires, decide among the rest.
 */
import { array, is, number, oneOf, refine, type Schema, union } from "../protocol/schema.ts";

/**
 * `"auto"`: every variant. `"single"`: those that do not require `threads`. `"threads"`: those that
 * do, and no other in their place. A list: the variants at these indices of the manifest, in its
 * order, each once.
 */
export type VariantOption = "auto" | "single" | "threads" | readonly number[];

/** Checks a `VariantOption`. A list out of the package's order is refused: it could not reorder them. */
export const variantOption: Schema<VariantOption> = /* @__PURE__ */ union([
  /* @__PURE__ */ oneOf(["auto", "single", "threads"] as const),
  /* @__PURE__ */ refine(
    /* @__PURE__ */ array(/* @__PURE__ */ number({ integer: true, minimum: 0 })),
    (list) =>
      list.length > 0 && list.every((index, i) => i === 0 || index > (list[i - 1] as number))
        ? undefined
        : "expected indices of variants, in the manifest's order, each once",
  ),
]);

/** The option as an attribute says it: a word, or indices separated by white space; anything else is none. */
export function parseVariant(text: string): VariantOption | undefined {
  const words = text.trim().split(/\s+/);
  const [word] = words;
  if (words.length === 1 && is(variantOption, word)) return word;
  const list = words.map((w) => (/^\d+$/.test(w) ? Number(w) : Number.NaN));
  return is(variantOption, list) ? list : undefined;
}
