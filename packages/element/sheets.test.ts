import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { minifyCss } from "./sheets.ts";

describe("minifyCss", () => {
  test("drops comments and white space, keeps the markers", async () => {
    const min = await minifyCss(
      "/* x */ a { b: c }\n  /*! required:begin */\n  d { e: f }\n  /*! required:end */",
    );
    expect(min).toContain("/*! required:begin */");
    expect(min).toContain("/*! required:end */");
    expect(min).not.toContain("x */");
    expect(min).toContain("a{b:c}");
  });

  test("leaves what looks like syntax inside a string alone", async () => {
    expect(await minifyCss('a::after { content: ";}"; color: red; }')).toContain('content:";}"');
    expect(await minifyCss('a::after { content: "  ,  "; }')).toContain('content:"  ,  "');
  });

  test("keeps layers, :state() and :has()", async () => {
    const min = await minifyCss(
      "@layer a.b { x:not(:state(m)), pre:has(+ y[z]:state(m)) { display: none } }",
    );
    expect(min).toContain("@layer a.b{");
    expect(min).toContain(":state(m)");
    expect(min).toContain(":has(+y[z]:state(m))");
  });

  test("the shipped sheets keep their rules and markers, in fewer bytes", async () => {
    for (const file of ["../view/playground.css", "static.css"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      const min = await minifyCss(source);
      expect(min.length).toBeLessThan(source.length * 0.8);
      expect(min.split("{").length).toBeGreaterThan(source.split("{").length * 0.6);
    }
    const playground = await minifyCss(
      readFileSync(new URL("../view/playground.css", import.meta.url), "utf8"),
    );
    expect(playground).toContain("/*! required:begin */");
    expect(playground).toContain("/*! required:end */");
  });
});
