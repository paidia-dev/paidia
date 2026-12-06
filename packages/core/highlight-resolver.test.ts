import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PatternHolder } from "../kernel/index.ts";
import { highlighterOf, resolvePatterns } from "./highlight.ts";

const grammarHash = createHash("sha256").update("the grammar file").digest("hex");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const form = (patterns: object, grammar = grammarHash) =>
  JSON.stringify({ compiled: 1, grammar, patterns });

/** An entry whose compiled form is `text`, served by a stubbed fetch. */
async function resolve(text: string, hash = sha(text)) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(text)),
  );
  const grammarData = {
    name: "toy",
    scopeName: "source.toy",
    patterns: [{ match: "a+", name: "keyword.control" }],
  };
  const entry: PatternHolder = {
    manifest: { id: "toy" },
    grammarData,
    compiledSource: { url: "https://example.test/toy.compiled.json", hash, grammar: grammarHash },
  };
  await resolvePatterns(entry);
  // The highlighter the model asks for is made from what was filed.
  // The form says `a+` is `c+`: coloured text is "ccc" if the form was used, "aaa" if the grammar was translated.
  const code = "ccc aaa";
  return highlighterOf(entry)
    .tokenize("toy", code)
    .filter((t) => t.classes)
    .map((t) => code.slice(t.from, t.to));
}

describe("a grammar's compiled form (D121)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is used when it is data of the closed shape; any other is refused with one note and the grammar is translated", async () => {
    const note = vi.spyOn(console, "info").mockImplementation(() => {});
    const good = await resolve(form({ "a+": { source: "c+", flags: "dgv" } }));
    expect(good).toEqual(["ccc"]);
    expect(note).not.toHaveBeenCalled();

    const refused: [string, string, string?][] = [
      ["a flag outside the list", form({ a: { source: "a", flags: "dgx" } })],
      ["a flag repeated", form({ a: { source: "a", flags: "dgg" } })],
      ["no indices", form({ a: { source: "a", flags: "gv" } })],
      ["a pattern that does not build", form({ a: { source: "(", flags: "dgv" } })],
      ["a form for another grammar", form({ a: { source: "a", flags: "dgv" } }, sha("other"))],
      ["not the shape", JSON.stringify({ compiled: 2 })],
      ["bytes that are not the manifest's", form({}), sha("x")],
    ];
    for (const [, text, hash] of refused) {
      note.mockClear();
      expect(await resolve(text, hash)).toEqual(["aaa"]);
      expect(note).toHaveBeenCalledTimes(1);
    }
  });
});
