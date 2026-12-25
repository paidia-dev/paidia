/**
 * Text of code as nodes (docs/plan.md D242): plain text, but for each character that turns the letters
 * after it. Such a one stands in a `<bdi>` of its own, which ends its effect, and the sheets draw its
 * number there (`.pg-turn`). It is the text's still: what is copied or read back is the code.
 * In HTML the same markup is `turnsHtml`'s (`data/turns.ts`).
 */
import { turnPieces } from "../data/turns.ts";

/** The mark of one such character, `text` the character itself, or none where the editor holds it. */
export function turnMark(name: string, text = "", doc: Document = document): HTMLElement {
  const mark = doc.createElement("bdi");
  mark.className = "pg-turn";
  mark.dir = "ltr";
  mark.setAttribute("data-pg-turn", name);
  mark.textContent = text;
  return mark;
}

/** `text` of code as nodes. */
export const codeText = (text: string, doc: Document = document): (Node | string)[] =>
  turnPieces(text).map((piece) =>
    piece.name === undefined ? piece.text : turnMark(piece.name, piece.text, doc),
  );
