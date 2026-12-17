import { describe, expect, it } from "vitest";
import { Highlighter } from "./highlight-build.ts";

describe("@paidia/core/highlight's Highlighter (D112, D121)", () => {
  it("translates a grammar's patterns by itself when it is given neither compiled patterns nor a translator", () => {
    const grammar = {
      name: "toy",
      scopeName: "source.toy",
      patterns: [{ match: "\\blet\\b", name: "keyword.control.toy" }],
    };
    const code = "let x";
    const words = new Highlighter([grammar])
      .tokenize("toy", code)
      .filter((t) => t.classes)
      .map((t) => code.slice(t.from, t.to));
    expect(words).toEqual(["let"]);
  });
});
