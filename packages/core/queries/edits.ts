/**
 * Server edits as the model's own text changes (docs/plan.md D85). An edit
 * is applied only if it lies in the reader's code: hidden code (setup,
 * prelude) is read-only, and an edit that reaches into it refuses the whole.
 */
import { offsetAt } from "../../protocol/text.ts";
import { checkChanges, type TextChange } from "../changes.ts";
import type { TextEdit } from "./shape.ts";

/**
 * `edits` against `document` as changes in the reader's code, which starts at
 * `codeStart` in the document and ends at `codeEnd` (the document's end unless a fixed text
 * follows it, D197); null if one touches the text before or after it, or the edits overlap.
 */
export function codeChanges(
  document: string,
  codeStart: number,
  edits: readonly TextEdit[],
  codeEnd: number = document.length,
): TextChange[] | null {
  const changes = edits
    .map((e) => ({
      from: offsetAt(document, e.range.start),
      to: offsetAt(document, e.range.end),
      insert: e.newText,
    }))
    .map((c) => (c.from <= c.to ? c : { ...c, from: c.to, to: c.from }));
  // Stable: inserts at one place keep the server's order.
  changes.sort((a, b) => a.from - b.from || a.to - b.to);
  if (changes.some((c) => c.from < codeStart || c.to > codeEnd)) return null;
  const inCode = changes.map((c) => ({ ...c, from: c.from - codeStart, to: c.to - codeStart }));
  try {
    checkChanges(inCode, codeEnd - codeStart);
  } catch {
    return null;
  }
  return inCode;
}
