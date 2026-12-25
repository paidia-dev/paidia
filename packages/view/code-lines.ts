// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Code as the view draws it: one `.pg-line` per line, its line feed in it, so that a hidden line takes
 * its feed with it, the tokens' text in their classes and the marks of `core/code-text.ts`. The last
 * line's feed is one that a `<pre>` does not draw as a line, wrapping or not: code ending in one keeps
 * its last, empty line, as the editor shows it.
 */
import { codeRows } from "../core/code-rows.ts";
import { codeText } from "../core/code-text.ts";
import type { Token } from "../core/highlight.ts";
import { h } from "./dom.ts";

export const codeLines = (text: string, tokens: readonly Token[] = []): HTMLElement[] =>
  codeRows(text, tokens, (piece, classes) =>
    classes ? [h("span", { class: classes }, ...codeText(piece))] : codeText(piece),
  ).map((row) => h("span", { class: "pg-line" }, ...row.flat(), "\n"));
