/**
 * What the editor draws of a server's semantic tokens (docs/plan.md D3, O8): the marks carry
 * the same classes as the grammar's (`pg-t-<role>`), plus `pg-t-type` and `pg-t-variable`,
 * which only a server can tell. `editor/tokens.ts` asks the session and places the answer.
 */
import { StateEffect, StateField } from "@codemirror/state";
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

export const setTokens = StateEffect.define<DecorationSet>();

export const tokensField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setTokens)) return e.value;
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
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
