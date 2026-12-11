import { join } from "node:path";
import { build } from "esbuild";
import { describe, expect, test } from "vitest";
import { createGrammarEngine, readCompiled } from "./grammar-engine.ts";

const one = { source: "a", flags: "dgu" };
const end = { segments: ["</", ">"], refs: [1], parts: ["<\\/", ">"], flags: "dgu" };
const form = (patterns: unknown, templates: unknown = [], compiled: unknown = 1) => ({
  compiled,
  patterns,
  templates,
});

test("a pattern with no expression is skipped, or throws", () => {
  const engine = (forgiving: boolean) =>
    createGrammarEngine({ compiled: readCompiled(form({ a: one })), forgiving });
  const scanner = engine(true).createScanner(["none", "a"]);
  expect(scanner.findNextMatchSync("ba", 0, 0)).toMatchObject({
    index: 1,
    captureIndices: [{ start: 1, end: 2 }],
  });
  expect(() => engine(false).createScanner(["none", "a"])).toThrow(/no translator for none/);
});

test("a bundler that splits by file loads the translator on demand (D121, D135)", async () => {
  const { metafile } = await build({
    entryPoints: { page: join(import.meta.dirname, "highlight.ts") },
    bundle: true,
    splitting: true,
    format: "esm",
    outdir: "out",
    write: false,
    metafile: true,
  });
  const files = Object.entries(metafile.outputs);
  const holders = files.filter(([, { inputs }]) =>
    /oniguruma-to-es/.test(Object.keys(inputs).join()),
  );
  const atOnce = new Set(["out/page.js"]);
  for (const file of atOnce)
    for (const { path, kind } of metafile.outputs[file]?.imports ?? [])
      if (kind === "import-statement") atOnce.add(path);
  expect(holders).toHaveLength(1);
  expect(holders.filter(([file]) => atOnce.has(file))).toEqual([]);
});

// That a refused form sends the highlighter to the translator is highlight-resolver.test.ts's.
describe("readCompiled", () => {
  test("a pattern is its expression, and a template's the one its captured text makes", () => {
    const expression = readCompiled(form({ "(?x) a": one }, [end]));
    expect(expression("(?x) a")).toEqual(/a/dgu);
    expect(expression("nobody's")).toBeUndefined();
    // The tokenizer escapes the captured text for a pattern: `a.b` is asked for as `a\.b`.
    expect(expression("</a\\.b>")).toEqual(/<\/a\.b>/dgu);
  });

  const refused: [what: string, form: unknown][] = [
    ["nothing", null],
    ["a list", []],
    ["another version", form({}, [], 2)],
    ["no patterns", form(undefined)],
    ["a list of patterns", form([])],
    ["no templates", form({}, null)],
    ["a pattern that is a string", form({ a: "a" })],
    ["a pattern with no source", form({ a: { flags: "dgv" } })],
    ["a pattern with no flags", form({ a: { source: "a" } })],
    ["a source over 100,000 characters", form({ a: { ...one, source: "a".repeat(100_001) } })],
    ["no flag", form({ a: { ...one, flags: "" } })],
    ["a flag outside the list", form({ a: { ...one, flags: "dgx" } })],
    ["a flag twice", form({ a: { ...one, flags: "dgg" } })],
    ["no `d`", form({ a: { ...one, flags: "gv" } })],
    ["neither `g` nor `y`", form({ a: { ...one, flags: "dv" } })],
    ["a pattern that does not build", form({ a: { ...one, source: "(" } })],
    ["a template that is none", form({}, ["a"])],
    ["a segment that is no string", form({}, [{ ...end, segments: ["a", 1] }])],
    ["a part that is no string", form({}, [{ ...end, parts: ["a", 1] }])],
    ["no references", form({}, [{ ...end, refs: undefined }])],
    ["a reference below zero", form({}, [{ ...end, refs: [-1] }])],
    ["a reference that is no whole number", form({}, [{ ...end, refs: [0.5] }])],
    ["more references than segments between", form({}, [{ ...end, refs: [1, 2] }])],
    ["fewer parts than segments", form({}, [{ ...end, parts: ["a"] }])],
    ["a template's flag twice", form({}, [{ ...end, flags: "dgg" }])],
  ];
  test.each(refused)("refuses %s", (_, value) => {
    expect(() => readCompiled(value)).toThrow();
  });
});
