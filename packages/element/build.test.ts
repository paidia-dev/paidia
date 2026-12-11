import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildElement } from "./build.ts";
import { closure, type Graph } from "./chunks.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";
import { measure, problems } from "./sizes.ts";

const dir = mkdtempSync(join(tmpdir(), "element-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let graph: Graph;
beforeAll(async () => {
  graph = await buildElement(dir);
}, 60_000);

/** The file that holds a module of the sources. */
const holding = (module: string): string =>
  Object.keys(graph).find((file) => graph[file]?.modules.includes(module)) ?? module;
/** How many files follow from one another, from `file` down its longest chain of static imports. */
const chain = (file: string): number => 1 + Math.max(0, ...(graph[file]?.imports ?? []).map(chain));

// A page finds the static imports of a file when it has parsed it, and the loader of the embed
// loads the deepest first: each level is a round trip before anything is drawn.
test("the files of a first playground are found in one parse, and none is deep", () => {
  const playground = holding("element/playground.ts");
  const direct = [playground, ...(graph[playground]?.imports ?? [])];
  expect([...closure(playground, graph)].filter((file) => !direct.includes(file))).toEqual([]);
  expect(chain(playground)).toBeLessThanOrEqual(5);
  expect(chain("define.js")).toBeLessThanOrEqual(2);
});

test.each([
  "define.js",
  "controls.js",
  "highlight.js",
  "index.js",
  "items.js",
  "element/control.ts",
  "element/items.ts",
  "element/output.ts",
  "element/upgrade.ts",
])("%s loads without the playground", (start) => {
  expect(closure(holding(start), graph)).not.toContain(holding("element/playground.ts"));
});

// `kernel/frozen.test.ts` holds it for the sources; the bundler could drop the call or put it later.
test.each([
  ["a page with a playground", "kernel/catalog.ts"],
  ["a page that only highlights", "highlight.js"],
])("%s freezes what the kernel checks with as its catalogue loads", (_, start) => {
  expect(closure(holding("element/playground.ts"), graph)).toContain(holding("kernel/catalog.ts"));
  const run = join(dir, "..", `${basename(dir)}.mjs`);
  // The protocol's schemas and lists, which the catalogue's file imports: first as they are made,
  // then as the page has them.
  writeFileSync(
    run,
    `const open = (v) => typeof v === "object" && v !== null &&
       (!Object.isFrozen(v) || Object.values(v).some(open));
     const checks = Object.values(await import("${join(dir, holding("protocol/outputs.ts"))}"));
     const before = checks.filter(open).length;
     await import("${join(dir, holding(start))}");
     console.log(JSON.stringify({ before: before > 10, after: checks.filter(open).length }));`,
  );
  const output = execFileSync(process.execPath, [run], { encoding: "utf8" });
  rmSync(run);
  expect(JSON.parse(output)).toEqual({ before: true, after: 0 });
});

test("each row has one file, and it holds the row's entry", () => {
  const { embed: _, ...rows } = MODULES;
  const table: Record<string, ModuleSpec> = rows;
  expect(problems(measure(dir, table), graph, table)).toEqual([]);
});
