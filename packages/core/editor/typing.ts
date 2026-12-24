/**
 * How the language is typed (docs/plan.md D9, D227): the manifest's `editor` as CodeMirror takes it. All
 * of it is plain text of the package; the patterns are made here.
 *
 * - `comments`: Ctrl/⌘+/ comments the lines, or takes the marks away.
 * - `brackets` and `quotes` close themselves, and `brackets` light up in pairs.
 * - `brackets` and `indentAfter`: the line after one is an `indentUnit` further in, and a closing bracket
 *   that starts a line goes back to where its line began. Any other line starts where the one before it
 *   does. A comment at the line's end does not count, nor does what stands in a string.
 * - `wordChars`: a word is what CodeMirror's `charCategorizer` calls one, for the word motions, for
 *   completion (`wordBefore`) and for `indentAfter` alike.
 */
import {
  bracketMatching,
  type IndentContext,
  indentOnInput,
  indentService,
  indentUnit,
  matchBrackets,
  syntaxTree,
} from "@codemirror/language";
import { CharCategory, EditorState, type Extension, findClusterBreak } from "@codemirror/state";
import type { Manifest } from "../../protocol/index.ts";

/** What closes itself with its own partner in CodeMirror's `closeBrackets`; beyond ASCII also a character and the next. */
const CLOSES = "()[]{}<>«»»«［］｛｝";
const closes = ([open, close]: readonly [string, string]) =>
  open.length === 1 &&
  (CLOSES.includes(open + close) ||
    (open > "\x7f" && close === String.fromCharCode(open.charCodeAt(0) + 1)));

const BRACKETS: [string, string][] = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
];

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
  const deeper = [...brackets.map(([open]) => open), ...indentAfter].filter(Boolean);
  const block = comments?.block;

  /** Whether the line before the break ends in a text that indents: `do`, and not the end of `undo`. */
  const opens = (state: EditorState, from: number, text: string): boolean => {
    const end = endOfCode(state, from, text);
    if (end === undefined) return false;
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
    const at = pos + after.search(/\S|$/);
    if (closers.has(after.trimStart().charAt(0))) {
      const match = matchBrackets(state, at + 1, -1, { brackets: pairs });
      if (match?.matched && match.end) return cx.lineIndent(match.end.from, -1);
    }
    const { from } = state.doc.lineAt(pos);
    const before = state.sliceDoc(from, pos);
    if (cx.simulatedBreak === null || !before.trim()) return null;
    return cx.lineIndent(from, -1) + (opens(state, from, before) ? cx.unit : 0);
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
