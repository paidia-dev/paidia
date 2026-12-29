/**
 * The files beside a playground's code that other playgrounds make (docs/plan.md D262), by the model: the
 * `linked-files` feature gives each its text and who wrote it, and the `notes` feature contributes and shows
 * them with the page's own. Apart from both, so that a page without such a file loads this alone.
 */
import type { SiblingFile } from "../data/notes.ts";
import type { FilePart } from "./model/feature.ts";

/** What a file is made of now; undefined while the page's own text stands for it. */
export type MadeFiles = (file: SiblingFile) => Omit<FilePart, "name"> | undefined;

export const madeFiles = new WeakMap<object, MadeFiles>();
