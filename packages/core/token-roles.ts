/**
 * The roles a token of the code can have, a class each (`pg-t-keyword`, docs/plan.md D9). Apart from the
 * highlighter (`highlight.ts`), so that an editor without colours does not load it (D228).
 */
export const ROLES = [
  "keyword",
  "string",
  "string-expression",
  "comment",
  "constant",
  "parameter",
  "function",
  "punctuation",
  "link",
  "inserted",
  "deleted",
  "changed",
] as const;

/** The classes of text in which a bracket or a quote is no code: a string's and a comment's. */
export const TEXT = /\bpg-t-(string|comment)/;

/**
 * What the editor's syntax tree calls text in which a bracket is a character or a word is a name (`literals` of
 * `Highlighter.tokenizeLine`), beside its classes. It is no class: the reader sees no difference.
 */
export const LITERAL = "pg-literal";
