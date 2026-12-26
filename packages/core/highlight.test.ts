import haskell from "@shikijs/langs/haskell";
import ocaml from "@shikijs/langs/ocaml";
import { describe, expect, it } from "vitest";
import { translate } from "./highlight-translate.ts";
import { escapeHtml, type Grammar, Highlighter } from "./highlight.ts";

const grammars = [...ocaml, ...haskell] as unknown as Grammar[];
// No time limit: the first line compiles its patterns, and a busy machine passes 500 ms.
const h = new Highlighter(grammars, { translate, tokenizeTimeLimit: 0 });

describe("highlighting", () => {
  it("refuses a grammar with patterns when it has neither compiled patterns nor a translator (D121)", () => {
    expect(() => new Highlighter(grammars)).toThrow(/compiled/);
    expect(
      () => new Highlighter([{ name: "x", scopeName: "source.x", patterns: [] }]),
    ).not.toThrow();
  });

  it("finds grammars by name and scope name", () => {
    expect(h.language("ocaml")).toBe("ocaml");
    expect(h.language("source.ocaml")).toBe("ocaml");
    expect(h.language("cobol")).toBeUndefined();
  });

  it("colours by a grammar without a name, which TextMate leaves optional (D190)", () => {
    const { name: _, ...unnamed } = ocaml[0] as unknown as Grammar;
    const own = new Highlighter([unnamed as Grammar], { translate, tokenizeTimeLimit: 0 });
    expect(own.toHtml("source.ocaml", "let x = 1")).toBe(h.toHtml("ocaml", "let x = 1"));
  });

  it("gives classes, never colours", () => {
    const tokens = h.tokenize("ocaml", 'let x = "hi" (* note *)');
    const at = (text: string) =>
      tokens.find((t) => 'let x = "hi" (* note *)'.slice(t.from, t.to).includes(text));
    expect(at("let")?.classes).toMatch(/pg-t-keyword/);
    expect(at("hi")?.classes).toMatch(/pg-t-string/);
    expect(at("note")?.classes).toMatch(/pg-t-comment/);
    for (const t of tokens) expect(t.classes).toMatch(/^(pg-t-[a-z-]+( |$))*$/);
  });

  it("carries state across lines, as the editor does line by line", () => {
    const first = h.tokenizeLine("ocaml", "(* a comment", undefined);
    const second = h.tokenizeLine("ocaml", "   still a comment *) let y = 1", first.state);
    expect(second.tokens[0]?.classes).toMatch(/pg-t-comment/);
    const whole = h.tokenize("haskell", "{- one\n two -}\nmain = pure ()");
    expect(whole.find((t) => t.from === 7)?.classes).toMatch(/pg-t-comment/);
  });

  it("leaves plain text without colours, and throws for any other name that is not loaded", () => {
    for (const name of ["text", "plaintext", "txt", "plain"])
      expect(h.toHtml(name, "a <b>\n\nc"), name).toBe("a &lt;b&gt;\n\nc");
    const { state } = h.tokenizeLine("ocaml", "(*", undefined);
    expect(h.tokenizeLine("text", "a 1", state)).toEqual({
      tokens: [{ from: 0, to: 3, classes: "" }],
      literals: [],
      state,
    });
    expect(h.language("text")).toBeUndefined();
    expect(() => h.toHtml("cobol", "a")).toThrow(/cobol/);
    const own = new Highlighter([{ ...ocaml[0], name: "text" } as unknown as Grammar], {
      translate,
    });
    expect(own.toHtml("text", "let x = 1")).toBe(h.toHtml("ocaml", "let x = 1"));
  });

  it("says where a line's text is a character's, and cuts no token there", () => {
    const parts = (language: string, line: string) => {
      const { tokens, literals } = h.tokenizeLine(language, line, undefined);
      return [literals, tokens].map((all) => all.map(({ from, to }) => line.slice(from, to)));
    };
    expect(parts("ocaml", "let c = '(' and d = f (1)")[0]).toEqual(["'('", "1"]);
    const [literals, tokens] = parts("haskell", 's = "a\\n("');
    expect(literals).toContain("\\n");
    expect(tokens?.at(-1)).toBe('"a\\n("');
  });

  it("writes HTML with classes, escaped, without style attributes", () => {
    const html = h.toHtml("ocaml", 'let lt = "<b>" && true');
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toMatch(/style=/);
    expect(html).toContain('class="pg-t-keyword"');
    expect(escapeHtml("a<b&c>")).toBe("a&lt;b&amp;c&gt;");
    // A character that turns the letters after it is marked, as in the editor (D242).
    expect(h.toHtml("ocaml", 'let s = "a\u202eb"\n')).toContain(
      '<bdi class="pg-turn" dir="ltr" data-pg-turn="U+202E">\u202e</bdi>b"',
    );
  });
});
