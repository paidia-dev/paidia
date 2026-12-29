/**
 * What the editor draws of a server's semantic tokens (docs/plan.md D3, O8): the marks carry
 * the same classes as the grammar's (`pg-t-<role>`), plus `pg-t-type` and `pg-t-variable`,
 * which only a server can tell. `editor/tokens.ts` asks the session and places the answer.
 *
 * What a name stands for the server knows, and a grammar guesses: there the server's colour wins, so its mark lies
 * inside the grammar's. Of strings, comments and the like the grammar tells more, such as an escape in a string: there
 * the server colours only what has no colour yet.
 */
import { Prec, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

/** LSP's standard token types, and the class each gets. */
const CLASSES: Record<string, string> = {
  namespace: "pg-t-type",
  type: "pg-t-type",
  class: "pg-t-type",
  enum: "pg-t-type",
  interface: "pg-t-type",
  struct: "pg-t-type",
  typeParameter: "pg-t-type",
  parameter: "pg-t-parameter",
  variable: "pg-t-variable",
  property: "pg-t-variable",
  enumMember: "pg-t-constant",
  event: "pg-t-variable",
  function: "pg-t-function",
  method: "pg-t-function",
  macro: "pg-t-keyword",
  keyword: "pg-t-keyword",
  modifier: "pg-t-keyword",
  comment: "pg-t-comment",
  string: "pg-t-string",
  number: "pg-t-constant",
  regexp: "pg-t-string",
  operator: "pg-t-punctuation",
  decorator: "pg-t-function",
};

/** The class of a token type; none for one that is not LSP's own, whatever a server calls it. */
export const classOf = (type: string): string | undefined =>
  Object.hasOwn(CLASSES, type) ? CLASSES[type] : undefined;

/** The types of tokens that are no names. */
const OTHERS = "keyword modifier comment string number regexp operator".split(" ");

/** Whether a token of this type is a name. */
export const isName = (type: string): boolean => !OTHERS.includes(type);

/** The server's marks: those of names, and the others. */
export interface TokenMarks {
  readonly names: DecorationSet;
  readonly others: DecorationSet;
}

export const setTokens = StateEffect.define<TokenMarks>();

export const tokensField = StateField.define<TokenMarks>({
  create: () => ({ names: Decoration.none, others: Decoration.none }),
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setTokens)) return e.value;
    if (!tr.docChanged) return value;
    return { names: value.names.map(tr.changes), others: value.others.map(tr.changes) };
  },
  // The mark with the higher precedence is the inner one; the grammar's has `Prec.high`.
  provide: (f) => [
    Prec.highest(EditorView.decorations.from(f, (marks) => marks.names)),
    EditorView.decorations.from(f, (marks) => marks.others),
  ],
});

const marks = new Map<string, Decoration>();
export const mark = (className: string) => {
  let m = marks.get(className);
  if (!m) {
    m = Decoration.mark({ class: className });
    marks.set(className, m);
  }
  return m;
};
