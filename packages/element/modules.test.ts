import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { CONFIGURATIONS, MODULES, type ModuleSpec } from "./modules.ts";
import { configurationSizes, measure, problems, sizesMarkdown, sizesText } from "./sizes.ts";

const modules = MODULES as Record<string, ModuleSpec>;
const golden = join(import.meta.dirname, "..", "..", "tests", "golden", "configurations");

describe("the table of modules (docs/plan.md D108)", () => {
  test("a built-in module's name has no dot, and it names its files and a declaration", () => {
    for (const [name, m] of Object.entries(modules)) {
      expect(name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(m.files.length).toBeGreaterThan(0);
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
  // The bundler gave two chunks one name: a golden list names both `common-*.js`.
  writeFileSync(join(dir, "common-AAAAAAAA.js"), "export const another = 4;\n");
  const row = (files: string[], needs: string[]): ModuleSpec => ({
    holds: "",
    by: ["a test"],
    loads: "parse",
    needs,
    files,
    reach: "page",
  });
  const table: Record<string, ModuleSpec> = {
    define: row(["define.js"], []),
    view: row(["view"], ["define"]),
    gone: row(["gone"], []),
  };
  const report = measure(dir, table);

  test("a module is its files and their imports, less what its needs load", () => {
    expect(report.modules["define"]?.files).toEqual(["define.js", "shells-AAAAAAAA.js"]);
    expect(report.modules["view"]?.files).toEqual(["common-CCCCCCCC.js", "view-BBBBBBBB.js"]);
  });

  test("a file no module claims and a row with no file are problems, and nothing else is", () => {
    expect(problems(report)).toEqual([
      "gone: no built file for gone",
      "common-AAAAAAAA.js: no module of modules.ts claims it",
      "stray-DDDDDDDD.js: no module of modules.ts claims it",
    ]);
  });

  test("the report gives each page's script by phase and each module, with the change since the record", () => {
    const sizes = configurationSizes(dir, report.files, {
      page: {
        parse: ["/element/define.js", "/element/shells-*.js", "/page.html"],
        active: [
          "/blobs/*.js",
          "/element/common-*.js",
          "/element/shells-*.js",
          "/element/view-*.js",
        ],
      },
      stale: { parse: ["/element/define.js", "/element/gone-*.js", "/element/shells-*.js"] },
      bundled: { parse: ["/bundled/page.js"] },
    });
    const define = report.modules["define"]?.size ?? 0;
    const view = report.modules["view"]?.size ?? 0;
    const recorded = sizesMarkdown(report, sizes)
      .replace(`| \`define\` | ${define} |`, `| \`define\` | ${2 * define} |`)
      .replace(`| \`view\` | ${view} |`, "| `view` | 50 |")
      .replace("| `gone` | 0 |\n", "");
    expect(sizesText(report, sizes, recorded)).toBe(`\
configuration page, echo, parse: ${define} B (unchanged)
configuration page, echo, active: ${view} B (unchanged)
configuration page, echo: ${define + view} B (unchanged)
configuration stale, echo: no built file for /element/gone-*.js, not counted
configuration stale, echo, parse: ${define} B (unchanged)
configuration stale, echo: ${define} B (unchanged)
configuration bundled: its script is not in this directory; the \`configurations\` test prints its bytes
module define: ${define} B (-${define} B, -50.0 %)  define.js shells-AAAAAAAA.js
module view: ${view} B (+${view - 50} B, +${(2 * (view - 50)).toFixed(1)} %)  common-CCCCCCCC.js view-BBBBBBBB.js
module gone: 0 B (new)`);
  });
});
