// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Text for a terminal (docs/plan.md D243). What a page, a program or a file's name says may be a stranger's, and
 * some characters steer the terminal that shows it, or turn the order of the text after them.
 */
import { TURNS } from "../protocol/turns.ts";

/** Every such character, but tabs and the ends of lines. */
const OBEYED = /* @__PURE__ */ new RegExp(
  String.raw`[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029${TURNS}]|\r(?!\n)`,
  "g",
);

const written = (text: string, which: RegExp): string =>
  text.replace(which, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** `text` with what a terminal obeys written out (`\u001b`); its lines and tabs stay. In JSON it means the same. */
export const printable = (text: string): string => written(text, OBEYED);

/** The same in one line. */
export const printableLine = (text: string): string => written(printable(text), /[\t\r\n]/g);
