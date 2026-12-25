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

/** What the pieces are told by (`\x60` is a backtick). An underscore within a word is a character. */
const INLINE = new RegExp(
  [
    // A character after a backslash.
    String.raw`\\(?<escaped>[!-/:-@[-\x60{-~])`,
    // Backticks, which open code if as many follow (`partners`).
    String.raw`(?<!\x60)(?<ticks>\x60+)`,
    // The words of a link, if they end in its address (`linkEnds`).
    String.raw`(?<!!)(?<open>\[)`,
    String.raw`<(?<address>https?://[^\s<>]+)>`,
    // Not read here, and so as written: a tag, a picture, and the address of a link that is none of the above.
    String.raw`(?<written></?[A-Za-z][\w-]*(?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?)*\s*/?>|\]\(\s*<?https?://[^\s<>]*)`,
    // An address by itself, with what may only follow it (`bareAddress`).
    String.raw`(?<![\p{L}\p{N}_])(?<bare>https?://[A-Za-z0-9-][^\s<]*)`,
    // Emphasis, if it is closed (`closers`).
    String.raw`(?<mark>(?:\*\*|(?<![\p{L}\p{N}_])__)(?=\S)|(?:\*|(?<![\p{L}\p{N}_])_)(?=[^\s*_]))`,
  ].join("|"),
  "gu",
);

/** Where each run of backticks that has a partner finds it: the next run of the same length. */
function partners(text: string): Map<number, number> {
  const last = new Map<number, number>();
  const next = new Map<number, number>();
  for (const { 0: run, index } of text.matchAll(/\x60+/g)) {
    const before = last.get(run.length);
    if (before !== undefined) next.set(before, index);
    last.set(run.length, index);
  }
  return next;
}

/**
 * The end of a link's words and its address, which may hold pairs of parentheses; a title may follow,
 * which is left out.
 */
const TARGET =
  /\]\(\s*(?:<(?<angled>https?:\/\/[^\s<>]+)>|(?<plain>https?:\/\/(?:[^\s<>()]|\((?:[^\s<>()]|\([^\s<>()]*\))*\))+))(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/uy;

const targetAt = (text: string, at: number) => {
  TARGET.lastIndex = at;
  return TARGET.exec(text) ?? undefined;
};

const ADDRESS = /https?:\/\//y;
/** The end of an address by itself: a star or an underscore belongs to it only with more of the address after it. */
const ADDRESS_END = /(?<![*_])(?:[*_]*(?:[\s<]|$)|[*_]+[?!.,:;'")])/g;
const PARENTHESES_END = /[\s)]|$/g;

/** The first place from `at` on where `end` matches, which it does for every `at`; one run is read once. */
function endOf(end: RegExp, text: string): (at: number) => number {
  let from = 0;
  let to = -1;
  return (at) => {
    if (at < from || at > to) {
      end.lastIndex = at;
      from = at;
      to = end.exec(text)?.index ?? text.length;
    }
    return to;
  };
}

/** The place after the piece of a text at `at`; past the text for a piece that does not end. */
type After = (at: number) => number;

/** What emphasis goes round, each as a whole: code, the address of a link and one by itself, a character. */
function emphasized(text: string): After {
  const addressEnd = endOf(ADDRESS_END, text);
  const parenthesesEnd = endOf(PARENTHESES_END, text);
  return (at) => {
    const char = text[at];
    if (char === "`") return text.indexOf("`", at + 1) + 1 || Infinity;
    if (char === "]" && text[at + 1] === "(") {
      const end = parenthesesEnd(at + 2);
      return text[end] === ")" ? end + 1 : Infinity;
    }
    ADDRESS.lastIndex = at;
    return char === "h" && ADDRESS.test(text) ? addressEnd(ADDRESS.lastIndex) : at + 1;
  };
}

const BRACKETS = /\[[^\][]*\]/y;

/** What the words of a link are: a pair of brackets with none inside, a character after a backslash, a character. */
const linkWords =
  (text: string): After =>
  (at) => {
    const char = text[at];
    if (char === "]") return Infinity;
    if (char === "\\") return /[^\n\r\u2028\u2029]/.test(text[at + 1] ?? "\n") ? at + 2 : Infinity;
    BRACKETS.lastIndex = at;
    if (char === "[") return BRACKETS.test(text) ? BRACKETS.lastIndex : Infinity;
    return at + 1;
  };

/**
 * Searches from the piece at a place, piece by piece, for one after it that `ends`. What a search went
 * over in vain ends no later one either, which stops there: all searches together read the text once.
 */
function search(text: string, after: After, ends: (at: number) => boolean) {
  const passed = new Set<number>();
  return (start: number): number | undefined => {
    for (let at = after(start); at < text.length && !passed.has(at); at = after(at)) {
      if (ends(at)) return at;
      passed.add(at);
    }
    return undefined;
  };
}

/** The searches for what closes each kind of emphasis, by its mark. */
function closers(text: string): Readonly<Record<string, (start: number) => number | undefined>> {
  const after = emphasized(text);
  const closer = (close: RegExp, first: string) =>
    search(text, after, (at) => {
      close.lastIndex = at;
      return text[at] === first && close.test(text);
    });
  return {
    "**": closer(/(?<=\S)\*\*(?!\*)/y, "*"),
    __: closer(/(?<=\S)__(?!\*)/y, "_"),
    "*": closer(/(?<=[^\s*])\*(?![\p{L}\p{N}]*_)/uy, "*"),
    _: closer(/(?<=[^\s*])_(?![\p{L}\p{N}]*_)/uy, "_"),
  };
}

/** The words of strong text without the pairs of stars that all of it stands in again: they say no more. */
function unwrapped(words: string, mark: string): string {
  let cut = 0;
  const inWords = (at: number) => /\S/.test(words.at(at) ?? "");
  while (
    mark === "**" &&
    words.length - 2 * cut > 4 &&
    words.startsWith("**", cut) &&
    words.endsWith("**", words.length - cut) &&
    inWords(cut + 2) &&
    inWords(-cut - 3)
  )
    cut += 2;
  return words.slice(cut, words.length - cut);
}

/** The address at the start of `text`, without the punctuation after it and a parenthesis it does not open. */
function bareAddress(text: string): string {
  let end = text.length;
  let unopened = text.split(")").length - text.split("(").length;
  for (;;) {
    const char = text[end - 1] ?? "";
    if (char === ")" && unopened > 0) unopened -= 1;
    else if (!/[?!.,:;*_'"~]/.test(char)) return text.slice(0, end);
    end -= 1;
    if (char !== ";") continue;
    // An entity goes as a whole.
    let name = end;
    while (/\w/.test(text[name - 1] ?? "")) name -= 1;
    if (name < end && text[name - 1] === "&") end = name - 1;
  }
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
  // One by one: a call takes only so many arguments.
  const add = (more: readonly NotePiece[]) => {
    for (const piece of more) pieces.push(piece);
  };
  const closer = closers(text);
  const linkEnd = search(text, linkWords(text), (at) => targetAt(text, at) !== undefined);
  let codes: Map<number, number> | undefined;
  let at = 0;
  for (;;) {
    INLINE.lastIndex = at;
    const found = INLINE.exec(text);
    if (!found) break;
    const { escaped, ticks, open, address, bare, mark } = found.groups as Partial<
      Record<string, string>
    >;
    words += text.slice(at, found.index);
    const its = bare === undefined ? found[0] : bareAddress(bare);
    at = found.index + its.length;
    /** The words `its` as what links to `to`, whose own pieces are `inner`; as written if that is not told for sure. */
    const link = (its: string, to: string, inner: (own: Marks) => NotePiece[]) => {
      if (!isPlain(to, bare !== undefined)) {
        words += its;
        return;
      }
      flush();
      // As the page's sink does, a link that may not be one is its words (D115).
      const url = marks.link ? undefined : linkOf(to);
      add(inner(url ? { ...marks, link: url } : marks));
    };
    if (escaped !== undefined) words += escaped;
    else if (address !== undefined || bare !== undefined) {
      const to = address ?? its;
      link(its, to, (own) => [{ text: to, ...own }]);
    } else if (open !== undefined) {
      const end = linkEnd(at);
      const target = end === undefined ? undefined : targetAt(text, end);
      if (end === undefined || !target) words += its;
      else {
        const linked = text.slice(at, end);
        at = end + target[0].length;
        const { angled, plain } = target.groups as Partial<Record<string, string>>;
        link(text.slice(found.index, at), angled ?? plain ?? "", (own) => inline(linked, own));
      }
    } else if (ticks !== undefined) {
      codes ??= partners(text);
      const end = codes.get(found.index);
      if (end === undefined) words += its;
      else {
        flush();
        const code = text.slice(at, end);
        // Spaces beside the backticks are there to hold one that belongs to the code.
        const held = code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code);
        pieces.push({ text: held ? code.slice(1, -1) : code, ...marks, code: true });
        at = end + ticks.length;
      }
    } else if (mark !== undefined) {
      const end = closer[mark]?.(at);
      if (end === undefined) {
        // The second star of two may open emphasis of its own.
        words += mark[0];
        at = found.index + 1;
      } else {
        flush();
        const own = mark.length === 2 ? { strong: true as const } : { em: true as const };
        add(inline(unwrapped(text.slice(at, end), mark), { ...marks, ...own }));
        at = end + mark.length;
      }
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
