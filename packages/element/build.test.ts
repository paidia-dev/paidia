import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildElement } from "./build.ts";
import { closure, type Graph } from "./chunks.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";
import { unnamed } from "./named.ts";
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
/**
 * How many round trips the files of `file` take: a file is fetched once the first file that imports
 * it statically is parsed, so the count is the deepest file's shortest path of static imports.
 */
function chain(file: string): number {
  const depth = new Map([[file, 1]]);
  for (const [at, level] of depth)
    for (const next of graph[at]?.imports ?? []) if (!depth.has(next)) depth.set(next, level + 1);
  return Math.max(...depth.values());
}

// A page finds the static imports of a file when it has parsed it. The playground's chunk names
// every file it needs itself, so they are all found in one parse, whatever their depth; the depth
// bound is for the embed's loader, which loads level by level, deepest first (D88).
test("the files of a first playground are found in one parse, and none is deep", () => {
  const playground = holding("element/playground.ts");
  const direct = [playground, ...(graph[playground]?.imports ?? [])];
  expect([...closure(playground, graph)].filter((file) => !direct.includes(file))).toEqual([]);
  expect(chain(playground)).toBeLessThanOrEqual(5);
  expect(chain("define.js")).toBeLessThanOrEqual(2);
});

// Each level that a file does not name itself is found one round trip later.
test.each([
  [
    "a page or an export",
    ["define.js", "controls.js", "highlight.js", "highlight-build.js", "index.js", "items.js"],
    [],
  ],
  [
    "`define.js`",
    [
      "element/playground.ts",
      "element/control.ts",
      "element/output.ts",
      "element/items.ts",
      "element/upgrade.ts",
    ],
    ["define.js"],
  ],
])("a file that %s loads names every file that comes with it", (_, starts, before) => {
  const known = new Set(before.flatMap((file) => [...closure(file, graph)]));
  for (const file of starts.map(holding)) {
    const direct = new Set([file, ...(graph[file]?.imports ?? [])]);
    const deeper = [...closure(file, graph)].filter(
      (name) => !direct.has(name) && !known.has(name),
    );
    expect({ file, deeper }).toEqual({ file, deeper: [] });
  }
});

test("a chunk of any row names what its page has not loaded before it", () => {
  const deeper = Object.keys(graph).flatMap((file) => unnamed(file, graph, MODULES));
  expect(deeper).toEqual([]);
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

// `kernel/frozen.test.ts` holds it for the sources; the bundler could drop a freeze.
test("the protocol's schemas and lists are frozen as the page's file makes them", () => {
  const run = join(dir, "..", `${basename(dir)}.mjs`);
  writeFileSync(
    run,
    `const open = (v) => typeof v === "object" && v !== null &&
       (!Object.isFrozen(v) || Object.values(v).some(open));
     const checks = Object.values(await import("${join(dir, holding("protocol/outputs.ts"))}"));
     console.log(JSON.stringify({ checks: checks.length > 10, open: checks.filter(open).length }));`,
  );
  const output = execFileSync(process.execPath, [run], { encoding: "utf8" });
  rmSync(run);
  expect(JSON.parse(output)).toEqual({ checks: true, open: 0 });
});

test("each row has one file, and it holds the row's entry", () => {
  const { embed: _, ...rows } = MODULES;
  const table: Record<string, ModuleSpec> = rows;
  expect(problems(measure(dir, table), graph, table)).toEqual([]);
});
