import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { minifyCss } from "./minify-css.ts";

describe("minifyCss", () => {
  test("drops comments and white space that carries nothing", () => {
    expect(minifyCss("/* a */\n.a, .b {\n  color: red;\n  margin: 0 auto;\n}\n")).toBe(
      ".a,.b{color: red;margin: 0 auto}",
    );
    expect(minifyCss("a > b { x: calc(1px + 2px) }")).toBe("a>b{x: calc(1px + 2px)}");
  });

  test("keeps strings and urls as they are", () => {
    expect(minifyCss('a::after { content: "  ,  "; }')).toBe('a::after{content: "  ,  "}');
    expect(minifyCss("a { b: url(data:image/svg+xml;utf8,<svg  a='1'>) }")).toBe(
      "a{b: url(data:image/svg+xml;utf8,<svg  a='1'>)}",
    );
    expect(minifyCss("a { content: 'a\\'  b'; }")).toBe("a{content: 'a\\'  b'}");
  });

  test("keeps the markers of the block `unstyled` keeps", () => {
    const min = minifyCss(
      "/* x */ a { b: c }\n  /* required:begin */\n  d { e: f }\n  /* required:end */",
    );
    expect(min).toBe("a{b: c}/* required:begin */ d{e: f}/* required:end */");
  });

  test("keeps a descendant combinator before a pseudo-class", () => {
    expect(minifyCss(".a   :hover { x: y }")).toBe(".a :hover{x: y}");
  });

  test("leaves the shipped sheets parseable: the same rules, fewer bytes", () => {
    for (const file of ["../view/playground.css", "static.css"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      const min = minifyCss(source);
      expect(min.length).toBeLessThan(source.length * 0.8);
      const sheet = (text: string) =>
        text
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\s+/g, "")
          .replace(/;}/g, "}");
      expect(sheet(min)).toBe(sheet(source));
    }
  });
});
