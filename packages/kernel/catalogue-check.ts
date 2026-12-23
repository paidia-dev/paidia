/**
 * The way to the checks of a translator's file (docs/plan.md D103, D130): `package-index.ts` imports this
 * file lazily, and this file re-exports `checkCatalogue`, which `registerMessages` imports
 * statically (D136). A module that an `import()` names and the first paint imports statically
 * is in the first paint's files, even when nothing there uses it; this file is the lazy one.
 */
export { checkCatalogue } from "../data/messages.ts";
