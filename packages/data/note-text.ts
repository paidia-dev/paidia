// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the static view and a mounted playground share of the authors' notes (docs/plan.md D206):
 * their numbers, and their texts as a list with no Markdown renderer, for a page with no script and
 * for paper; an exercise's hints are texts of the same kind (D172).
 */
import type { ShownPart } from "./attributes.ts";
import { linkOf, OVERRIDE } from "./link.ts";

/** A note and its number, from 1. */
export interface NoteOrder<T> {
  readonly note: T;
  readonly n: number;
}

/** Where the notes of a part stand among all: the prelude's first, then the code's. */
const ORDER = (part: ShownPart | undefined): number =>
  part === "prelude" ? 0 : part === undefined ? 1 : 2;

/** The notes in reading order, numbered: by their part, then by their line. */
export const numbered = <
  T extends { readonly line: number; readonly part?: ShownPart | undefined },
>(
  notes: readonly T[],
): NoteOrder<T>[] =>
  [...notes]
    .sort((a, b) => ORDER(a.part) - ORDER(b.part) || a.line - b.line)
    .map((note, i) => ({ note, n: i + 1 }));

/** A piece of a note's text, and what its author's Markdown says of it. */
export interface NotePiece {
  readonly text: string;
  /** It stood between backticks. */
  readonly code?: true;
  readonly strong?: true;
  readonly em?: true;
  /** Where it links to: an `http(s)` address, under the rule of every link (`link.ts`). */
  readonly link?: { readonly href: string; readonly host: string };
}

/** A character of an address by itself: a star or an underscore, only with more of the address after it. */
const OF_ADDRESS = String.raw`(?:[^\s<*_]|[*_]+(?=[^\s<*_?!.,:;'")]))`;

/** What emphasis goes round, each as a whole: code, the address of a link, one by itself, a character. */
const INSIDE = String.raw`(?:\x60[^\x60]*\x60|\]\([^\s)]*\)|https?://${OF_ADDRESS}*(?!${OF_ADDRESS})|(?!\]\(|https?://)[^\x60])+?`;

/** What the pieces are told by (`\x60` is a backtick). An underscore within a word is a character. */
const INLINE = new RegExp(
  [
    // A character after a backslash.
    String.raw`\\(?<escaped>[!-/:-@[-\x60{-~])`,
    // Code, between as many backticks on both sides.
    String.raw`(?<!\x60)(?<ticks>\x60+)(?!\x60)(?<code>[\s\S]*?[^\x60])\k<ticks>(?!\x60)`,
    // A link with words. Its address may hold pairs of parentheses, and a title may follow, which is left out.
    String.raw`(?<!!)\[(?<words>(?:\\.|[^\\\][]|\[[^\][]*\])+)\]\(\s*(?:<(?<angled>https?://[^\s<>]+)>|(?<target>https?://(?:[^\s<>()]|\((?:[^\s<>()]|\([^\s<>()]*\))*\))+))(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)`,
    String.raw`<(?<address>https?://[^\s<>]+)>`,
    // Not read here, and so as written: a tag, a picture, and the address of a link that is none of the above.
    String.raw`(?<written></?[A-Za-z][\w-]*(?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?)*\s*/?>|\]\(\s*<?https?://[^\s<>]*)`,
    // An address by itself, with what may only follow it (`bareAddress`).
    String.raw`(?<![\p{L}\p{N}_])(?<bare>https?://[A-Za-z0-9-][^\s<]*)`,
    String.raw`(?<two>\*\*|(?<![\p{L}\p{N}_])__)(?=\S)(?<strong>${INSIDE})(?<=\S)\k<two>(?!\*)`,
    String.raw`(?<one>\*|(?<![\p{L}\p{N}_])_)(?=[^\s*_])(?<em>${INSIDE})(?<=[^\s*])\k<one>(?![\p{L}\p{N}_]*_)`,
  ].join("|"),
  "gu",
);

/** The address at the start of `text`, without the punctuation after it and a parenthesis it does not open. */
function bareAddress(text: string): string {
  const address = text.replace(/(?:[?!.,:;*_'"~]|&\w+;)+$/, "");
  const open = address.endsWith(")") && address.split(")").length > address.split("(").length;
  if (open) return bareAddress(address.slice(0, -1));
  return address;
}

/**
 * Whether an address says itself. A renderer has rules of its own for an escape and an entity in one, and for a
 * star, a lone parenthesis and a closing bracket in one by itself: such an address stays as it was written.
 */
const isPlain = (address: string, bare: boolean): boolean =>
  !/\\|&#?\w+;/.test(address) && (!bare || /^(?:[^()*\]]|\([^()*\]]*\))*$/.test(address));

type Marks = Omit<NotePiece, "text">;

function inline(text: string, marks: Marks): NotePiece[] {
  const pieces: NotePiece[] = [];
  let words = "";
  const flush = () => {
    if (words !== "") pieces.push({ text: words, ...marks });
    words = "";
  };
  let at = 0;
  for (;;) {
    INLINE.lastIndex = at;
    const found = INLINE.exec(text);
    if (!found) break;
    const {
      escaped,
      code,
      words: linked,
      angled,
      target,
      address,
      bare,
      strong,
      em,
    } = found.groups as Partial<Record<string, string>>;
    const its = bare === undefined ? found[0] : bareAddress(bare);
    words += text.slice(at, found.index);
    at = found.index + its.length;
    const to = angled ?? target ?? address ?? (bare && its);
    if (escaped !== undefined) words += escaped;
    else if (to !== undefined) {
      const link = marks.link ? undefined : linkOf(to);
      if (!isPlain(to, bare !== undefined)) words += its;
      else {
        flush();
        // As the page's sink does, a link that may not be one is its words (D115).
        const own = link ? { ...marks, link } : marks;
        pieces.push(...(linked === undefined ? [{ text: to, ...own }] : inline(linked, own)));
      }
    } else if (code !== undefined) {
      flush();
      // Spaces beside the backticks are there to hold one that belongs to the code.
      const inner = /^ [\s\S]*[^ ][\s\S]* $/.test(code) ? code.slice(1, -1) : code;
      pieces.push({ text: inner, ...marks, code: true });
    } else if (strong !== undefined) {
      flush();
      pieces.push(...inline(strong, { ...marks, strong: true }));
    } else if (em !== undefined) {
      flush();
      pieces.push(...inline(em, { ...marks, em: true }));
    } else words += its;
  }
  words += text.slice(at);
  flush();
  return pieces;
}

/**
 * An author's text without a Markdown renderer: its paragraphs, each in pieces that say what is code,
 * strong, emphasis or a link. The rest of its Markdown (a list, a heading, HTML) stays as its author
 * wrote it.
 */
export const notePieces = (text: string): NotePiece[][] =>
  text
    .replaceAll(OVERRIDE, "")
    .split(/\n(?:[ \t]*\n)+/)
    .filter((paragraph) => paragraph.trim() !== "")
    .map((paragraph) => inline(paragraph, {}));

/** The words alone of an author's text, as a screen reader is told them. */
export const noteWords = (text: string): string =>
  notePieces(text)
    .map((pieces) => pieces.map((piece) => piece.text).join(""))
    .join("\n\n");
