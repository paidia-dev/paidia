// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which of a package's variants a site lets run (docs/plan.md D160): the value of
 * `configure({ variants })` for a language and of a playground's `variant` option. It only leaves
 * variants out: the package's order, and what each requires, decide among the rest.
 */
import { array, number, oneOf, refine, type Schema, union } from "../protocol/schema.ts";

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
