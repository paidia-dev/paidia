import { afterEach, describe, expect, it, vi } from "vitest";
import { Highlighter } from "./highlight-build.ts";

const grammar = {
  name: "toy",
  scopeName: "source.toy",
  patterns: [{ match: "\\blet\\b", name: "keyword.control.toy" }],
};
/** The coloured words of `code`. */
const words = (code: string, options?: ConstructorParameters<typeof Highlighter>[1]) =>
  new Highlighter([grammar], options)
    .tokenize("toy", code)
    .filter((t) => t.classes)
    .map((t) => code.slice(t.from, t.to));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("@paidia/core/highlight's Highlighter (D112, D121)", () => {
  it("translates a grammar's patterns by itself when it is given neither compiled patterns nor a translator", () => {
    expect(words("let x")).toEqual(["let"]);
  });

  it("colours a whole line however slow the machine is, but stops after 500 ms on a page, and where a build says so", () => {
    // Each look at the clock is a second after the last.
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    expect(words("let x; let y")).toEqual(["let", "let"]);
    expect(words("let x; let y", { tokenizeTimeLimit: 500 })).toEqual([]);
    vi.stubGlobal("document", {});
    expect(words("let x; let y")).toEqual([]);
  });
});
