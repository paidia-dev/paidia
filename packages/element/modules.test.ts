import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { chunkName, sharedNames } from "./chunks.ts";
import { CONFIGURATIONS, MODULES, type ModuleSpec } from "./modules.ts";
import {
  configurationSizes,
  measure,
  problems,
  sizesMarkdown,
  sizesText,
  unborneNeeds,
} from "./sizes.ts";

const modules = MODULES as Record<string, ModuleSpec>;
const packages = join(import.meta.dirname, "..");
const golden = join(packages, "..", "tests", "golden", "configurations");

describe("the table of modules (docs/plan.md D108)", () => {
  test("a built-in module's name has no dot, and it names a declaration and a source that exists", () => {
    for (const [name, m] of Object.entries(modules)) {
      expect(name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(m.by.length).toBeGreaterThan(0);
      const sources = [packages, join(packages, "..", "node_modules")];
      expect(
        sources.some((dir) => existsSync(join(dir, m.entry))),
        m.entry,
      ).toBe(true);
    }
  });

  test("no two modules have one built file's name", () => {
    const names = Object.values(modules).map((m) => m.file ?? `${chunkName(m.entry)}-*.js`);
    expect(names).toEqual([...new Set(names)]);
  });

  test("two chunks with one name before their hashes are found, whatever the hash looks like", () => {
    expect(
      sharedNames([
        "argv-AAAAAAAA.js",
        "core.argv-AAAAAAAA.js",
        "view-verdicts-BBBBBBBB.js",
        "items.js",
        "items-AAAAAAAA.js",
      ]),
    ).toEqual([]);
    expect(sharedNames(["argv-AAAAAAAA.js", "argv-argv-argv.js", "argv-B_-BBBBB.js"])).toEqual([
      "argv",
    ]);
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
  const element = join(dir, "element");
  mkdirSync(element);
  mkdirSync(join(dir, "chunks"));
  // Each file with the files it imports and the modules the bundler put in it.
  const built: Record<string, { imports: string[]; modules: string[]; entries?: string[] }> = {
    "define.js": { imports: ["../chunks/shells-AAAAAAAA.js"], modules: ["element/define.ts"] },
    "../chunks/shells-AAAAAAAA.js": { imports: [], modules: ["element/shells.ts"] },
    "../chunks/view-BBBBBBBB.js": {
      imports: ["../chunks/shells-AAAAAAAA.js", "../chunks/common-CCCCCCCC.js"],
      modules: ["view/parts.ts", "view/view.ts"],
      entries: ["view/view.ts"],
    },
    "../chunks/common-CCCCCCCC.js": { imports: [], modules: ["view/dom.ts"] },
    "../chunks/core.common-AAAAAAAA.js": { imports: [], modules: ["core/common.ts"] },
    "../chunks/stray-DDDDDDDD.js": {
      imports: [],
      modules: ["core/stray.ts"],
      entries: ["core/stray.ts"],
    },
    // Another module's file with the name of a row.
    "../chunks/moved-EEEEEEEE.js": { imports: [], modules: ["core/moved.ts"] },
  };
  for (const file of Object.keys(built))
    writeFileSync(join(element, file), `export const a = "${file}";\n`);
  writeFileSync(join(element, "view.css"), "a { color: red }\n");
  writeFileSync(join(element, "chunks.json"), JSON.stringify({ chunks: built }));
  const graph = Object.fromEntries(
    Object.entries(built).map(([file, b]) => [file, { entries: [], ...b }]),
  );
  const row = (entry: string, needs: string[], file?: string): ModuleSpec => ({
    holds: "",
    by: ["a test"],
    loads: "parse",
    needs,
    entry,
    ...(file ? { file } : {}),
    reach: "page",
  });
  const table: Record<string, ModuleSpec> = {
    define: row("element/define.ts", [], "define.js"),
    sheet: row("view/view.css", [], "view.css"),
    view: row("view/view.ts", ["define"]),
    gone: row("core/gone.ts", []),
    moved: row("view/moved.ts", []),
  };
  const report = measure(dir, table);

  test("a module is its files and their imports, less what its needs load", () => {
    expect(report.modules["define"]?.files).toEqual(["../chunks/shells-AAAAAAAA.js", "define.js"]);
    expect(report.modules["view"]?.files).toEqual([
      "../chunks/common-CCCCCCCC.js",
      "../chunks/view-BBBBBBBB.js",
    ]);
  });

  test("a lazy module with no row, a row with no file and a file no row reaches are problems, and nothing else is", () => {
    expect(problems(report, graph, table)).toEqual([
      "core/stray.ts (in ../chunks/stray-DDDDDDDD.js): no row of modules.ts names it",
      "gone: no built file for core/gone.ts",
      "moved: no built file for view/moved.ts",
      "../chunks/core.common-AAAAAAAA.js: no row of modules.ts reaches it",
      "../chunks/stray-DDDDDDDD.js: no row of modules.ts reaches it",
    ]);
  });

  test("a need that neither the build nor a tested page bears out is a problem, by its row", () => {
    const file = (modules: string[], imports: string[], lazy: string[] = []) => ({
      modules,
      entries: modules,
      imports,
      lazy,
    });
    const shells = ["../chunks/shells-AAAAAAAA.js"];
    const lazy = {
      "define.js": file(["element/define.ts"], shells),
      "../chunks/shells-AAAAAAAA.js": file(
        ["element/shells.ts"],
        [],
        ["../chunks/one-BBBBBBBB.js", "../chunks/two-CCCCCCCC.js"],
      ),
      "../chunks/one-BBBBBBBB.js": file(["element/one.ts"], shells),
      "../chunks/two-CCCCCCCC.js": file(["element/two.ts"], shells),
    };
    // `define` loads both; `one` and `two` come side by side, so `two` needing `one` is believed.
    const rows = {
      define: row("element/define.ts", [], "define.js"),
      one: row("element/one.ts", ["define"]),
      two: row("element/two.ts", ["define", "one"]),
    };
    const start = ["/element/define.js", "/chunks/shells-*.js"];
    const side = { parse: [...start, "/chunks/one-*.js", "/chunks/two-*.js"] };
    const unborne =
      "two needs one: neither file imports the other, and no tested page fetches one in an earlier phase";
    expect(unborneNeeds(lazy, { side }, rows)).toEqual([unborne]);
    // A page with `one` first bears it out; one with `two` alone refutes it.
    const first = { parse: start, active: ["/chunks/one-*.js"], use: ["/chunks/two-*.js"] };
    expect(unborneNeeds(lazy, { side, first }, rows)).toEqual([]);
    const alone = { parse: [...start, "/chunks/two-*.js"] };
    expect(unborneNeeds(lazy, { side, alone }, rows)).toEqual([
      "two needs one: alone fetches two and has not fetched one",
      unborne,
    ]);
  });

  test("the report gives each page's script by phase and each module, with the change since the record", () => {
    const sizes = configurationSizes(report.files, {
      page: {
        parse: ["/element/define.js", "/chunks/shells-*.js", "/page.html"],
        active: ["/blobs/*.js", "/chunks/common-*.js", "/chunks/shells-*.js", "/chunks/view-*.js"],
      },
      stale: { parse: ["/element/define.js", "/chunks/gone-*.js", "/chunks/shells-*.js"] },
      bundled: { parse: ["/bundled/page.js"] },
    });
    const define = report.modules["define"]?.size ?? 0;
    const view = report.modules["view"]?.size ?? 0;
    const recorded = sizesMarkdown(report, sizes)
      .replace(`| \`define\` | ${define} |`, `| \`define\` | ${2 * define} |`)
      .replace(`| \`view\` | ${view} |`, "| `view` | 50 |")
      .replace("| `gone` | 0 |\n", "");
    const [sheet, moved] = [report.modules["sheet"]?.size, report.modules["moved"]?.size];
    expect(sizesText(report, sizes, recorded)).toBe(`\
configuration page, echo, parse: ${define} B (unchanged)
configuration page, echo, active: ${view} B (unchanged)
configuration page, echo: ${define + view} B (unchanged)
configuration stale, echo: no built file for /chunks/gone-*.js, not counted
configuration stale, echo, parse: ${define} B (unchanged)
configuration stale, echo: ${define} B (unchanged)
configuration bundled: its script is not in this directory; the \`configurations\` test prints its bytes
module define: ${define} B (-${define} B, -50.0 %)  ../chunks/shells-AAAAAAAA.js define.js
module sheet: ${sheet} B (unchanged)  view.css
module view: ${view} B (+${view - 50} B, +${(2 * (view - 50)).toFixed(1)} %)  ../chunks/common-CCCCCCCC.js ../chunks/view-BBBBBBBB.js
module gone: 0 B (new)
module moved: ${moved} B (unchanged)  ../chunks/moved-EEEEEEEE.js`);
  });
});
