/// <reference types="vite/client" />
/**
 * The look of bands and of the compare pane (docs/plan.md D90): a module of its own, loaded the
 * first time a band is drawn or a pane compares, so a page that uses neither downloads none of it.
 */
import { addDefaultSheet } from "../core/styles.ts";
import css from "./marks.css?raw";

/** Adds the sheet to every playground's roots, once. */
export const useMarksSheet = (): void => addDefaultSheet(css);
