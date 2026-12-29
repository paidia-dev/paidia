import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildElement } from "./build.ts";
import { type ChunkTable, closure, type Graph } from "./chunks.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";
import { unnamed } from "./named.ts";
import { writeMapped } from "./pinned.ts";
import { measure, problems } from "./sizes.ts";

const root = mkdtempSync(join(tmpdir(), "element-"));
const dir = join(root, "cdn");
const element = join(dir, "element");
const mapped = join(dir, "mapped");
/** The core package's, as `packages/build/npm-mapped.ts` writes it. */
const PREFIX = "@paidia/core/cdn/mapped/";
afterAll(() => rmSync(root, { recursive: true, force: true }));
let graph: Graph;
beforeAll(async () => {
  graph = await buildElement(dir);
  writeMapped(dir, mapped, PREFIX);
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

test("the licence texts of what the files hold lie beside them", () => {
  const read = (...path: string[]) => readFileSync(join(...path), "utf8");
  expect(read(dir, "licenses.md")).toMatch(/^## @codemirror\/view [\d.]+ \(MIT\)$/m);
  for (const name of ["LICENSE-MIT", "LICENSE-APACHE"])
    expect(read(dir, `${name}.txt`)).toBe(read(import.meta.dirname, "..", "..", name));
});

// A page finds the static imports of a file when it has parsed it. The playground's chunk names
// every file it needs itself, so they are all found in one parse, whatever their depth. The depth
// bound is for the loader (D151), which inserts a module's script once its imports have loaded:
// one round trip per level, so define.js costs at most 2 and a playground at most 5.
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

test("nothing is preloaded: a preload would answer the checked load unchecked", () => {
  const scripts = [element, join(dir, "chunks")].flatMap((at) =>
    readdirSync(at)
      .filter((name) => name.endsWith(".js"))
      .map((name) => join(at, name)),
  );
  expect(scripts).toContain(join(element, "define.js"));
  // The loader alone names it: it refuses a page's preload without the table's hash.
  const preloads = scripts.filter((file) =>
    /modulepreload|__vitePreload/.test(readFileSync(file, "utf8")),
  );
  expect(preloads).toEqual([join(element, "loader.js")]);
});

// `kernel/frozen.test.ts` holds it for the sources; the bundler could drop a freeze.
test("the protocol's schemas and lists are frozen as the page's file makes them", () => {
  const run = join(root, `${basename(dir)}.mjs`);
  writeFileSync(
    run,
    `const open = (v) => typeof v === "object" && v !== null &&
       (!Object.isFrozen(v) || Object.values(v).some(open));
     const checks = Object.values(await import("${join(element, holding("protocol/outputs.ts"))}"));
     console.log(JSON.stringify({ checks: checks.length > 10, open: checks.filter(open).length }));`,
  );
  const output = execFileSync(process.execPath, [run], { encoding: "utf8" });
  rmSync(run);
  expect(JSON.parse(output)).toEqual({ checks: true, open: 0 });
});

test("each row has one file, and it holds the row's entry", () => {
  // The scripts of `cdn/` are `embed-build.ts`'s, which this build does not run.
  const { embed: _, "embed-frame": _client, "embed-page": _page, pack: _pack, ...rows } = MODULES;
  const table: Record<string, ModuleSpec> = rows;
  // Only which file is whose counts here: compressing them all takes seconds.
  const report = measure(dir, table, () => 0);
  expect(problems(report, graph, table)).toEqual([]);
});

// A page's own origin loads `element/` and `chunks/`; another origin, through the loader, `mapped/` (D151).
test("the two copies hold the same chunks; only the mapped one has the guard and its prefix", () => {
  const tableOf = (at: string) =>
    JSON.parse(readFileSync(join(at, "chunks.json"), "utf8")) as ChunkTable;
  const own = tableOf(element);
  const map = tableOf(mapped);
  expect(Object.keys(map.chunks)).toEqual(Object.keys(own.chunks).map((name) => basename(name)));
  expect([own.prefix, map.prefix]).toEqual([undefined, PREFIX]);
  // The loader names the guard and `define.js`'s address: it installs the one and checks the other.
  const holding = (at: string, text: string) =>
    readdirSync(at).filter(
      (f) =>
        f.endsWith(".js") && f !== "loader.js" && readFileSync(join(at, f), "utf8").includes(text),
    );
  for (const at of [element, join(dir, "chunks")])
    for (const text of ["paidia.guard", "paidiaModuleUrl"]) expect(holding(at, text)).toEqual([]);
  expect(holding(mapped, "paidiaModuleUrl")).toEqual(["define.js"]);
  expect(holding(mapped, '"./')).toEqual([]);
});
