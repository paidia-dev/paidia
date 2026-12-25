/**
 * The characters in the editor's text that turn the letters after them (docs/plan.md D242): each is
 * drawn as a mark with its number, in its place, so the letters stand in the order that the program
 * has them in. The document keeps the character: it is copied, stored and run as it is, and the cursor
 * takes it as one. CodeMirror's own list lacks some of them and has others that turn nothing.
 */
import type { Extension } from "@codemirror/state";
import { highlightSpecialChars } from "@codemirror/view";
import { TURN, turnName } from "../../data/turns.ts";
import { turnMark } from "../code-text.ts";

export const turnMarks: Extension = /* @__PURE__ */ highlightSpecialChars({
  specialChars: TURN,
  render: (code) => turnMark(turnName(String.fromCharCode(code))),
});
