/**
 * How the language is typed (docs/plan.md D9, D227): the manifest's `editor` as CodeMirror takes it. All
 * of it is plain text of the package; the patterns are made here.
 *
 * - `comments`: Ctrl/⌘+/ comments the lines, or takes the marks away.
 * - `brackets` and `quotes` close themselves, and `brackets` light up in pairs.
 * - `brackets` and `indentAfter` (D227, D236): the line after one that leaves a bracket open, or ends in a
 *   text of `indentAfter`, is one `indentUnit` further in. After a line that closes a bracket of an
 *   earlier one, the next starts where that one's line would have gone on. A closing bracket that starts
 *   a line goes to where the line of its opening one starts. Any other line starts where the one before it
 *   does. What stands in a string or a comment, is a character (`'('`) or a symbol (`:do`), does not count.
 * - `wordChars`: a word is what CodeMirror's `charCategorizer` calls one, for the word motions, for
 *   completion (`wordBefore`) and for `indentAfter` alike.
 */
import {
  bracketMatching,
  type IndentContext,
  indentOnInput,
  indentService,
  indentUnit,
  syntaxTree,
} from "@codemirror/language";
import {
  CharCategory,
  EditorState,
  type Extension,
  Facet,
  findClusterBreak,
} from "@codemirror/state";
import type { Manifest } from "../../protocol/index.ts";
import { LITERAL, TEXT } from "../token-roles.ts";

const PAIRS = "()[]{}<>«»»«［］｛｝";
/** What CodeMirror's `closeBrackets` closes `open` with: its partner; without one, itself in ASCII, else the next character. */
export function closing(open: string): string {
  for (let i = 0; i < PAIRS.length; i += 2) if (PAIRS[i] === open) return PAIRS.charAt(i + 1);
  return open < "\x80" ? open : String.fromCodePoint((open.codePointAt(0) as number) + 1);
}
/** Whether `closeBrackets` writes a pair of the language as it is. */
const closes = ([open, close]: readonly [string, string]) =>
  open.length === 1 && open !== close && closing(open) === close;

const BRACKETS: [string, string][] = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
];

/** Whether the reader is typing the name of a symbol (D260), which the language server is not asked to complete. */
export const namesSymbol = Facet.define<(state: EditorState) => boolean>();

/** The start of the word that ends at `pos` in its line; `pos` itself without one. */
export function wordBefore(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  const category = state.charCategorizer(pos);
  let at = pos;
  while (at > line.from) {
    const before = line.from + findClusterBreak(line.text, at - line.from, false);
    if (category(state.sliceDoc(before, at)) !== CharCategory.Word) break;
    at = before;
  }
  return at;
}

/** Where the line that starts at `from` ends without the blanks and the comment at its end; undefined in a string. */
function endOfCode(state: EditorState, from: number, text: string): number | undefined {
  const tree = syntaxTree(state);
  let end = from + text.trimEnd().length;
  for (;;) {
    const node = end > from ? tree.resolveInner(end, -1) : undefined;
    if (node?.name.includes("pg-t-string")) return undefined;
    if (!node?.name.includes("pg-t-comment")) return end;
    end = from + state.sliceDoc(from, Math.max(from, node.from)).trimEnd().length;
  }
}

/** What a stretch of code leaves for others: brackets it opens, and those it closes that it did not open, in order. */
interface Loose {
  /** Each by its pair's place in `brackets`, and where the code goes on after it. */
  opens: { kind: number; after: number }[];
  closes: number[];
}

/** A line above that opened a bracket. */
interface Opened {
  from: number;
  /** Another bracket of the line, before that one, is open too. */
  inside: boolean;
  /** Nothing follows the bracket in its line. */
  last: boolean;
}

/** The nodes of the syntax tree whose brackets are text. */
const NO_CODE = new RegExp(`${TEXT.source}|${LITERAL}`);

/** How far up a bracket's partner is looked for, in characters: as far as CodeMirror looks for one to light up. */
const FAR = 10_000;

/** The manifest's `editor` as an extension: every field is read here. */
export function syntaxExtension({
  comments,
  brackets = BRACKETS,
  quotes = ['"'],
  indentAfter = [],
  indentUnit: unit = "  ",
  wordChars,
}: NonNullable<Manifest["editor"]> = {}): Extension {
  // CodeMirror matches brackets of one character each.
  const single = brackets.filter(([open, close]) => open.length === 1 && close.length === 1);
  const pairs = single.map((pair) => pair.join("")).join("");
  const closers = new Set(single.map(([, close]) => close));
  /** Every bracket, a longer one before one that it begins with. */
  const marks = brackets
    .flatMap((pair, kind) => pair.map((text, i) => ({ text, kind, closes: i === 1 })))
    .filter(({ text }) => text !== "")
    .sort((a, b) => b.text.length - a.text.length);
  const deeper = indentAfter.filter(Boolean);
  const block = comments?.block;

  /** Whether the bracket at `at` is one: `end` is a whole word, and not the end of `append`. */
  const whole = (state: EditorState, text: string, at: number): boolean => {
    if (!/^\p{Alphabetic}/u.test(text)) return true;
    const word = state.wordAt(at);
    return word?.from === at && word.to === at + text.length;
  };

  /**
   * The brackets of `from` to `to` that have no partner in it. A closing one takes the last open one of
   * its kind, and with it what was left open inside; what stands in a string or a comment, or is a character, is text.
   */
  const loose = (state: EditorState, from: number, to: number): Loose => {
    const opens: Loose["opens"] = [];
    const closes: number[] = [];
    const code = state.sliceDoc(from, to);
    const tree = syntaxTree(state);
    for (let i = 0; i < code.length; i++) {
      const mark = marks.find(
        ({ text }) => code.startsWith(text, i) && whole(state, text, from + i),
      );
      if (!mark || NO_CODE.test(tree.resolveInner(from + i, 1).name)) continue;
      i += mark.text.length - 1;
      const { kind } = mark;
      const partner = opens.findLastIndex((open) => open.kind === kind);
      if (!mark.closes) opens.push({ kind, after: from + i + 1 });
      else if (partner >= 0) opens.length = partner;
      else closes.push(kind);
    }
    return { opens, closes };
  };

  /**
   * The line above `from` that opened the outermost of `closes`; none for a bracket without a partner
   * (`a)` in a shell's `case`).
   */
  const openedAt = (
    state: EditorState,
    from: number,
    closes: readonly number[],
  ): Opened | undefined => {
    let wanted = [...closes];
    for (let line = state.doc.lineAt(from); line.from > 0 && from - line.from < FAR; ) {
      line = state.doc.lineAt(line.from - 1);
      const above = loose(state, line.from, line.to);
      for (let open = above.opens.pop(); open; open = above.opens.pop()) {
        // Those before its partner have none.
        wanted = wanted.slice(wanted.indexOf(open.kind) + 1);
        if (wanted.length === 0)
          return {
            from: line.from,
            inside: above.opens.length > 0,
            last: open.after === endOfCode(state, line.from, line.text),
          };
      }
      wanted = [...above.closes, ...wanted];
    }
    return undefined;
  };

  /** Whether the line before the break ends in a text that indents: `do`, and not the end of `undo` nor the symbol `:do`. */
  const opens = (state: EditorState, from: number, text: string): boolean => {
    const end = endOfCode(state, from, text);
    if (end === undefined || syntaxTree(state).resolveInner(end, -1).name.includes(LITERAL))
      return false;
    const code = state.sliceDoc(from, end);
    return deeper.some((text) => {
      const start = end - text.length;
      return (
        code.endsWith(text) &&
        (!/^\p{Alphabetic}/u.test(text) || wordBefore(state, start) === start)
      );
    });
  };

  /** The column of a new line, and of one that a closing bracket was typed at the start of; else null: as it is. */
  const indent = (cx: IndentContext, pos: number): number | null => {
    const { state } = cx;
    const after = cx.textAfterPos(pos);
    const { from } = state.doc.lineAt(pos);
    const here = loose(state, from, pos);
    const closer = after.trimStart().charAt(0);
    if (closers.has(closer)) {
      const kind = brackets.findIndex(([, close]) => close === closer);
      const opened = here.opens.some((open) => open.kind === kind)
        ? undefined
        : openedAt(state, from, [...here.closes, kind]);
      // Enter before the `)` of `f(a, )` goes on inside: the editor wrote it as the `(` was typed.
      if (cx.simulatedBreak === null || opened?.last)
        return opened ? cx.lineIndent(opened.from, -1) : null;
    }
    const before = state.sliceDoc(from, pos);
    if (cx.simulatedBreak === null || !before.trim()) return null;
    if (here.opens.length > 0) return cx.lineIndent(from, -1) + cx.unit;
    const opened = here.closes.length > 0 ? openedAt(state, from, here.closes) : undefined;
    const deep = opens(state, from, before) || opened?.inside === true;
    return cx.lineIndent(opened?.from ?? from, -1) + (deep ? cx.unit : 0);
  };

  const data = {
    closeBrackets: {
      brackets: [
        ...brackets.filter(closes).map(([open]) => open),
        ...quotes.filter((quote) => quote < "\x80"),
      ],
      before: [...new Set([...")]}:;>", ...closers])].join(""),
    },
    commentTokens: {
      ...(comments?.line ? { line: comments.line } : {}),
      ...(block ? { block: { open: block[0], close: block[1] } } : {}),
    },
    indentOnInput: { test: (typed: string) => closers.has(typed.trim()) },
    ...(wordChars ? { wordChars } : {}),
  };
  return [
    indentUnit.of(unit),
    indentService.of(indent),
    indentOnInput(),
    bracketMatching({ brackets: pairs }),
    EditorState.languageData.of(() => [data]),
  ];
}
