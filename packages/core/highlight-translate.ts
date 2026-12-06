// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Oniguruma to JavaScript (docs/plan.md D121): Shiki's translator, `oniguruma-to-es`, with
 * the options of its JavaScript engine. About 14.8 kB, its own chunk (`highlight-translate`):
 * a page downloads it only for a grammar that has no compiled form (`core/highlight.ts`
 * registers it with the catalogue, which loads it beside such a grammar). Pure: a pattern in,
 * a `RegExp` out.
 */
import { defaultJavaScriptRegexConstructor } from "@shikijs/engine-javascript";
import type { Translate } from "./grammar-engine.ts";

export const translate: Translate = (pattern) =>
  defaultJavaScriptRegexConstructor(pattern, { target: "auto" });
