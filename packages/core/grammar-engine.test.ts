import { describe, expect, test } from "vitest";
import { readCompiled } from "./grammar-engine.ts";

const one = { source: "a", flags: "dgu" };
const end = { segments: ["</", ">"], refs: [1], parts: ["<\\/", ">"], flags: "dgu" };
const form = (patterns: unknown, templates: unknown = [], compiled: unknown = 1) => ({
  compiled,
  patterns,
  templates,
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
