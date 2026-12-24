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
