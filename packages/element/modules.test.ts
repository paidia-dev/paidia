import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { CONFIGURATIONS, MODULES, type ModuleSpec } from "./modules.ts";
import { ceiling, measure, problems } from "./sizes.ts";

const modules = MODULES as Record<string, ModuleSpec>;
const golden = join(import.meta.dirname, "..", "..", "tests", "golden", "configurations");

describe("the table of modules (docs/plan.md D108)", () => {
  test("a built-in module's name has no dot, and it names its files, a budget and a declaration", () => {
    for (const [name, m] of Object.entries(modules)) {
      expect(name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(m.files.length).toBeGreaterThan(0);
      expect(Number.isInteger(m.budget) && m.budget > 0).toBe(true);
      expect(m.by.length).toBeGreaterThan(0);
    }
  });

  test("every module it needs is a row, and nothing needs itself through others", () => {
    const visit = (name: string, path: string[]): void => {
      expect(path).not.toContain(name);
      for (const need of modules[name]?.needs ?? []) {
        expect(Object.keys(modules)).toContain(need);
        visit(need, [...path, name]);
      }
    };
    for (const name of Object.keys(modules)) visit(name, []);
  });

  test("every tested configuration has its golden list", () => {
    for (const name of Object.keys(CONFIGURATIONS))
      expect(existsSync(join(golden, `${name}.json`)), name).toBe(true);
  });

  test("a ceiling is 2 % above the size, rounded up to 100 B", () => {
    expect(ceiling(1000)).toBe(1100);
    expect(ceiling(9800)).toBe(10000);
    expect(ceiling(0)).toBe(0);
  });
});

describe("sizes of a built directory", () => {
  const dir = mkdtempSync(join(tmpdir(), "sizes-"));
  writeFileSync(join(dir, "define.js"), 'import "./shells-AAAAAAAA.js";\nexport const a = 1;\n');
  writeFileSync(join(dir, "shells-AAAAAAAA.js"), "export const shells = 1;\n");
  writeFileSync(
    join(dir, "view-BBBBBBBB.js"),
    'import "./shells-AAAAAAAA.js";\nimport "./common-CCCCCCCC.js";\nexport const v = 1;\n',
  );
  writeFileSync(join(dir, "common-CCCCCCCC.js"), "export const common = 2;\n");
  writeFileSync(join(dir, "stray-DDDDDDDD.js"), "export const s = 3;\n");
  const row = (files: string[], needs: string[], budget: number): ModuleSpec => ({
    holds: "",
    by: ["a test"],
    loads: "parse",
    needs,
    files,
    budget,
    reach: "page",
  });
  const table: Record<string, ModuleSpec> = {
    define: row(["define.js"], [], 1000),
    view: row(["view"], ["define"], 1),
    gone: row(["gone"], [], 1000),
  };
  const report = measure(dir, table);

  test("a module is its files and their imports, less what its needs load", () => {
    expect(report.modules["define"]?.files).toEqual(["define.js", "shells-AAAAAAAA.js"]);
    expect(report.modules["view"]?.files).toEqual(["common-CCCCCCCC.js", "view-BBBBBBBB.js"]);
  });

  test("a file no module claims, a row with no file and a size over budget are problems", () => {
    const found = problems(report, table);
    expect(found).toContain("stray-DDDDDDDD.js: no module of modules.ts claims it");
    expect(found).toContain("gone: no built file for gone");
    expect(found.some((f) => f.startsWith("view: "))).toBe(true);
    expect(found.some((f) => f.startsWith("define: "))).toBe(false);
  });
});
