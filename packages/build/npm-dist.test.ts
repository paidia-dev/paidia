/**
 * The npm packages' `dist/` (docs/plan.md D135, D148), built once into a temporary directory: the
 * core's tree with the framework packages' directories still in it (`adapters/<name>/`).
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, test } from "vitest";
import { listFiles } from "./npm-check.ts";
import { buildDist } from "./npm-dist.ts";
import { PACKAGES } from "./npm-common.ts";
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

/** The core's exports a page's script may import. */
const PAGE = [
  ".",
  "./data",
  "./i18n",
  "./element",
  "./element/define",
  "./highlight",
  "./items",
  "./controls",
  "./shared",
  "./loader",
  "./static",
] as const;

/** The framework packages a page's script may import (Angular's is the compiler's, not this build's). */
const FRAMEWORKS = ["react", "preact", "vue", "svelte", "solid"] as const;

test("a page's entries reach no module of Node's", () => {
  const entries = [
    ...PAGE.flatMap((key) => targets(EXPORTS[key])),
    ...PACKAGES.filter((p) => FRAMEWORKS.includes(p.id as never)).flatMap((p) =>
      Object.values(p.exports ?? {})
        .flatMap(targets)
        .map((path) => path.replace("./dist/", `./dist/${p.holds}/`)),
    ),
  ].flatMap((path) => /^\.\/dist\/(.+\.js)$/.exec(path)?.[1] ?? []);
  expect(entries).toContain("adapters/react/server.js");
  const { files, packages } = reached(entries, STATIC, LAZY);
  expect(files).toContain("kernel/engine.js");
  expect(packages).toContain("@codemirror/view");
  expect(packages.filter((name) => name.startsWith("node:"))).toEqual([]);
});

test("a framework package imports the core by its exports, and no file of it by its path", () => {
  const { files, packages } = reached(["adapters/vue/index.js"], STATIC, LAZY);
  expect(files.filter((file) => !file.startsWith("adapters/vue/"))).toEqual([]);
  expect(packages).toContain("@paidia/core/element/define");
});

test("`createModel` alone starts with no element, no view and no editor", () => {
  const { files, packages } = reached(["core/model/model.js"], STATIC);
  // The engine's code loads at the first start (D141).
  expect(files).toContain("kernel/engine/handle.js");
  expect(files).not.toContain("kernel/engine.js");
  expect(files.filter((file) => /^(?:element|view|core\/editor)\b/.test(file))).toEqual([]);
  expect(packages.filter((name) => !name.startsWith("@paidia/"))).toEqual([]);
});

test("the parser of pages is held in one file, with its notices, and imported by no name", () => {
  expect([...scripts].filter(([, code]) => /\bfrom\s*["']parse5["']/.test(code))).toEqual([]);
  expect(reached(["build/page.js"], STATIC, LAZY).files).toContain("build/parse5.js");
  const notices = JSON.parse(scripts.get("licenses.json") ?? "[]") as { name: string }[];
  expect(notices.map(({ name }) => name)).toEqual(["entities", "parse5", "brotli"]);
  expect(scripts.get("licenses.md")).toContain("Bundled in: `build/parse5.js`");
});

test("the script that unpacks a package's files is a finished text: a site's bundler leaves it whole", async () => {
  const text = "a packed file";
  // As Angular's build does for `async` with zone.js.
  const options = { supported: { "async-await": false }, keepNames: true, bundle: true } as const;
  const entry = join(pkg, "dist", "kernel/brotli/unpacker.js");
  const { outputFiles } = await build({
    ...options,
    entryPoints: [entry],
    format: "iife",
    globalName: "made",
    write: false,
  });
  const script = new Function(`${outputFiles[0]?.text}\nreturn made.UNPACKER;`)() as string;
  const said = await new Promise<{ file?: Blob }>((postMessage) => {
    const self: { postMessage: typeof postMessage; onmessage?: (event: object) => void } = {
      postMessage,
    };
    new Function("self", script)(self);
    const file = new Blob([new Uint8Array(brotliCompressSync(text))]);
    self.onmessage?.({ data: { file, size: text.length, type: "" } });
  });
  expect(await said.file?.text()).toBe(text);
});

test("the build adds no preload: the site's bundler adds its own", () => {
  const preloads = [...scripts].filter(([, code]) => /modulepreload|__vitePreload/.test(code));
  expect(preloads.map(([name]) => name)).toEqual([
    // `paidia pack` and `paidia verify` read a page for its own.
    "build/pack-page.js",
    "build/verify-pack.js",
    // The loader refuses a page's preload without the table's hash.
    "element/loader-core.js",
    "element/loader.js",
  ]);
});
