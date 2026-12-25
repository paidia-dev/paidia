/// <reference types="vite/client" />
/**
 * The look of bands and of a line diff (docs/plan.md D90), and a diff's line: a module of its own,
 * loaded the first time a band is drawn, a pane compares or a solution opens (D172), so a page that
 * uses none of them downloads none of it.
 */
import type { DiffLine } from "../core/diff.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { h } from "./dom.ts";
import css from "./marks.css?raw";

/** Adds the sheet to every playground's roots, once. */
export const useMarksSheet = (): void => addDefaultSheet(css);

const SIGN = { same: " ", ins: "+", del: "-" } as const;
const TAG = { same: "span", ins: "ins", del: "del" } as const;

/**
 * One line of a diff with its sign, in an element of the class `pg-compare`; no `line` is a column's empty
 * cell. `draw` makes the nodes of its text: `codeText` where the text is code (D242).
 */
export function diffLine(
  line: DiffLine | undefined,
  className = "pg-diff-one",
  draw: (text: string) => readonly (Node | string)[] = (text) => [text],
): HTMLElement {
  if (!line) return h("div", { class: `pg-diff-line ${className} pg-diff-empty` });
  return h(
    "div",
    { class: `pg-diff-line pg-diff-${line.kind} ${className}` },
    h("span", { class: "pg-diff-sign", "aria-hidden": "true" }, SIGN[line.kind]),
    h(TAG[line.kind], undefined, ...draw(line.text === "" ? "​" : line.text)),
  );
}
