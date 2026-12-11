/** The npm package's `dist/` (docs/plan.md D135), built once into a temporary directory. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { listFiles } from "./npm-check.ts";
import { buildDist } from "./npm-dist.ts";
import { EXPORTS, targets } from "./npm-exports.ts";

const pkg = mkdtempSync(join(tmpdir(), "npm-dist-"));
const scripts = new Map<string, string>();

beforeAll(async () => {
  await buildDist(pkg);
  for (const file of listFiles(join(pkg, "dist")))
    scripts.set(file, readFileSync(join(pkg, "dist", file), "utf8"));
});
afterAll(() => rmSync(pkg, { recursive: true }));

const STATIC = /^(?:import|export)\b[^"'`;]*["']([^"']+)["'];$/gm;
const LAZY = /\bimport\("([^"]+)"\)/g;

/** What `entries` import, directly or not, by the imports of the forms `kinds`: files and packages. */
function reached(entries: string[], ...kinds: RegExp[]) {
  const files = new Set(entries);
  const packages = new Set<string>();
  for (const file of files)
    for (const kind of kinds)
      for (const [, name = ""] of (scripts.get(file) ?? "").matchAll(kind))
        if (name.startsWith(".")) files.add(normalize(join(dirname(file), name)));
        else packages.add(name);
  expect([...files].filter((file) => file.endsWith(".js") && !scripts.has(file))).toEqual([]);
  return { files: [...files], packages: [...packages] };
}

/** The exports a page's script may import. */
const PAGE = [
  ".",
  "./data",
  "./i18n",
  "./element",
  "./element/define",
  "./highlight",
  "./items",
  "./controls",
  "./loader",
  "./static",
  "./react",
  "./preact",
  "./vue",
  "./svelte",
  "./solid",
] as const;

test("a page's entries reach no module of Node's", () => {
  const entries = PAGE.flatMap((key) => targets(EXPORTS[key])).flatMap(
    (path) => /^\.\/dist\/(.+\.js)$/.exec(path)?.[1] ?? [],
  );
  const { files, packages } = reached(entries, STATIC, LAZY);
  expect(files).toContain("kernel/engine.js");
  expect(packages).toContain("@codemirror/view");
  expect(packages.filter((name) => name.startsWith("node:"))).toEqual([]);
});

test("`createModel` alone starts with no element, no view and no editor", () => {
  const { files, packages } = reached(["core/model/model.js"], STATIC);
  expect(files).toContain("kernel/engine.js");
  expect(files.filter((file) => /^(?:element|view|core\/editor)\b/.test(file))).toEqual([]);
  expect(packages.filter((name) => !name.startsWith("@paidia/"))).toEqual([]);
});

test("the build adds no preload: the site's bundler adds its own", () => {
  const preloads = [...scripts].filter(([, code]) => /modulepreload|__vitePreload/.test(code));
  // The loader refuses a page's preload without the table's hash.
  expect(preloads.map(([name]) => name)).toEqual(["element/loader.js"]);
});
