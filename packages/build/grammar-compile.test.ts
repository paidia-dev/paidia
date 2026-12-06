import { describe, expect, it } from "vitest";
import { compileGrammar, serialiseCompiled, verifyCompiled } from "./grammar-compile.ts";

/** A bracket string closed by the same number of `=` it opened with, and a here-document: ends that refer to their begin. */
const grammar = JSON.stringify({
  name: "toy",
  scopeName: "source.toy",
  patterns: [
    { begin: "\\[(=*)\\[", end: "\\]\\1\\]", name: "string.quoted" },
    { begin: "<<(\\w+)\\.", end: "^\\1$", name: "string.unquoted" },
    { match: "\\b(?:let|in)\\b", name: "keyword.control" },
  ],
});
const samples = [
  "let [==[ a ]] b ]==] in [[x]]\n<<EOF. a.b\nEOF\nlet",
  "[=[ . * ( ]=] [===[ ]===] <<A.B. \nA\nB\n",
];

describe("a compiled grammar's end patterns that refer to the begin (D121)", () => {
  it("are kept as templates, give the translated grammar's tokens, and are refused for another grammar", () => {
    const result = compileGrammar(grammar, samples);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.form.templates).toHaveLength(2);
    const text = serialiseCompiled(result.form);
    expect(verifyCompiled(grammar, text, samples)).toBeUndefined();
    expect(verifyCompiled(`${grammar} `, text, samples)).toBe(
      "it was made for another grammar file",
    );
  });
});
