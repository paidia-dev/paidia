// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The page's way to the translator (docs/plan.md D121): `core/highlight.ts` imports this file
 * lazily, and this file re-exports `translate` from the module `@paidia/core/highlight`'s build
 * entry imports statically. A module that one entry imports statically and another
 * dynamically makes the bundler add a runtime helper chunk to every page; this file is the
 * dynamic one, so the page's graph stays as it was.
 */
export { translate } from "./highlight-translate.ts";
