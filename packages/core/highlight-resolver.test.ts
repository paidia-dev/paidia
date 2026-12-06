import { afterEach, describe, expect, it, vi } from "vitest";
import type { PatternHolder } from "../kernel/index.ts";
import { highlighterOf, resolvePatterns } from "./highlight.ts";

const form = (patterns: object, templates: unknown[] = []) => ({
  compiled: 1,
  grammar: "0".repeat(64),
  patterns,
  templates,
});

/** The words coloured in "ccc aaa" by the highlighter made for an entry read from `compiledForm`. */
async function resolve(compiledForm: unknown) {
  const grammarData = {
    name: "toy",
    scopeName: "source.toy",
    patterns: [{ match: "a+", name: "keyword.control" }],
  };
  const entry: PatternHolder = { manifest: { id: "toy" }, grammarData, compiledForm };
  await resolvePatterns(entry);
  // The form says `a+` is `c+`: coloured text is "ccc" if the form was used, "aaa" if the grammar was translated.
  const code = "ccc aaa";
  return highlighterOf(entry)
    .tokenize("toy", code)
    .filter((t) => t.classes)
    .map((t) => code.slice(t.from, t.to));
}

describe("a grammar's compiled form (D121)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is used when it is data of the closed shape; any other is refused with one note and the grammar is translated", async () => {
    const note = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await resolve(form({ "a+": { source: "c+", flags: "dgv" } }))).toEqual(["ccc"]);
    expect(note).not.toHaveBeenCalled();

    const refused: [string, unknown][] = [
      ["a flag outside the list", form({ a: { source: "a", flags: "dgx" } })],
      ["a flag repeated", form({ a: { source: "a", flags: "dgg" } })],
      ["no indices", form({ a: { source: "a", flags: "gv" } })],
      ["a pattern that does not build", form({ a: { source: "(", flags: "dgv" } })],
      [
        "a template with too few parts",
        form({}, [{ segments: ["a", "b"], refs: [1], parts: ["a"], flags: "dgv" }]),
      ],
      ["not the shape", { compiled: 2 }],
    ];
    for (const [, value] of refused) {
      note.mockClear();
      expect(await resolve(value)).toEqual(["aaa"]);
      expect(note).toHaveBeenCalledTimes(1);
    }
  });
});
