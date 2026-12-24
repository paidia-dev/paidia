/**
 * An author's words as nodes with no Markdown renderer (docs/plan.md D206, D172): what a note and a
 * hint show until the renderer is there (`queries/markup.ts`), or if it does not come, and the list of
 * the notes for paper. A link is its words and its host, underlined, with no address to press: the
 * kernel's sink alone makes a link (D111).
 */
import { type NotePiece, notePieces } from "../data/note-text.ts";

const wrap = (tag: string, ...children: (Node | string)[]): HTMLElement => {
  const element = document.createElement(tag);
  element.append(...children);
  return element;
};

function nodesOf(piece: NotePiece, i: number, all: readonly NotePiece[]): (Node | string)[] {
  let node: Node | string = piece.text;
  if (piece.code) node = wrap("code", node);
  if (piece.em) node = wrap("em", node);
  if (piece.strong) node = wrap("strong", node);
  if (!piece.link) return [node];
  node = wrap("u", node);
  return all[i + 1]?.link === piece.link
    ? [node]
    : [node, " ", wrap("bdi", `(${piece.link.host})`)];
}

/** The paragraphs of `text`. */
export const noteNodes = (text: string): HTMLElement[] =>
  notePieces(text).map((pieces) => wrap("p", ...pieces.flatMap(nodesOf)));
