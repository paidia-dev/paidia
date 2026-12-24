import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, test } from "vitest";
import { buildElement } from "./build.ts";
import { type ChunkTable, GUARD, sri } from "./chunks.ts";
import { checkPinned, pinned, writeMapped } from "./pinned.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "pinned-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Three modules and a loader: `define` shares `shared` with `lazy`, which it loads on a call. */
const FILES: Record<string, string> = {
  "define.ts": `import { shared } from "./shared.ts";
    export const eager = () => shared("é");
    export const go = () => import("./lazy.ts").then((m) => m.lazy());`,
  "shared.ts": "export const shared = (text: string) => [text, globalThis.location ?? null];",
  "lazy.ts": `import { shared } from "./shared.ts"; export const lazy = () => shared("lazy");`,
  "loader.ts": "export const load = (url: string) => import(/* @vite-ignore */ url);",
};

/** Builds `FILES` and `files`, minified as the elements are; returns what holds `element/` and `chunks/`. */
async function built(files: Record<string, string> = {}): Promise<string> {
  const dir = mkdtempSync(join(root, "build-"));
  for (const [name, text] of Object.entries({ ...FILES, ...files })) {
    mkdirSync(dirname(join(dir, "src", name)), { recursive: true });
    writeFileSync(join(dir, "src", name), text);
  }
  const entry = { define: join(dir, "src/define.ts"), loader: join(dir, "src/loader.ts") };
  await build({
    configFile: false,
    logLevel: "silent",
    root: dir,
    plugins: [pinned()],
    build: {
      outDir: join(dir, "out"),
      lib: { entry, formats: ["es"] },
      rollupOptions: {
        output: {
          entryFileNames: "element/[name].js",
          chunkFileNames: "chunks/[name]-[hash].js",
          minify: true,
        },
      },
    },
  });
  return join(dir, "out");
}

const tableOf = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "chunks.json"), "utf8")) as ChunkTable;

const elementOf = async (files?: Record<string, string>) => join(await built(files), "element");

/**
 * The mapped directory of a build, with the prefix its own file URL: Node resolves it as a page's
 * import map would resolve `@paidia/core/cdn/mapped/`.
 */
function mappedOf(dir: string): string {
  const to = join(dir, "..", "mapped");
  writeMapped(dir, to, pathToFileURL(`${to}/`).href);
  return to;
}

/** Runs `script` beside the files of `dir`; returns what it logged, parsed. */
function run(dir: string, script: string): unknown {
  const file = join(dir, "run.mjs");
  writeFileSync(file, script);
  const output = execFileSync(process.execPath, [file], { encoding: "utf8" });
  rmSync(file);
  return JSON.parse(output);
}

/** Calls `go()` of `define.js`, then again with a guard that refuses, and logs what it saw. */
const guarded = `import * as define from "./define.js";
  const before = await define.go();
  const asked = [];
  globalThis[Symbol.for("${GUARD}")] = async (...args) => {
    asked.push(args);
    throw new Error("refused");
  };
  const after = await define.go().catch((error) => error.message);
  console.log(JSON.stringify({ paidiaModuleUrl: define.paidiaModuleUrl ?? null, before, asked, after }));`;

describe("the plugin", () => {
  test("pins every script with its static imports; the files import each other by their paths", async () => {
    const dir = await elementOf();
    const { chunks } = tableOf(dir);
    const [lazy, shared, define, loader, ...others] = Object.keys(chunks);
    expect([define, loader, others]).toEqual(["define.js", "loader.js", []]);
    expect(lazy).toMatch(/^\.\.\/chunks\/lazy-/);
    expect(chunks["define.js"]?.imports).toEqual([shared]);
    expect(chunks[lazy as string]?.imports).toEqual([shared]);
    for (const [name, { hash }] of Object.entries(chunks))
      expect(sri(readFileSync(join(dir, name)))).toBe(hash);
    expect(() => checkPinned(dir)).not.toThrow();
    // No guard and no address of its own: a page's own origin loads these.
    expect(run(dir, guarded)).toEqual({
      paidiaModuleUrl: null,
      before: ["lazy", null],
      asked: [],
      after: ["lazy", null],
    });
  });

  test("the mapped directory: the same files, imported through the prefix, each lazy one behind the guard", async () => {
    const cdn = await built();
    const to = mappedOf(cdn);
    const files = tableOf(join(cdn, "element")).chunks;
    const flat = (names: string[]) => names.map((name) => basename(name));
    const prefix = pathToFileURL(`${to}/`).href;
    const table = tableOf(to);
    expect(table.prefix).toBe(prefix);
    expect(Object.keys(table.chunks)).toEqual(flat(Object.keys(files)));
    const lazy = Object.keys(table.chunks)[0] as string;
    const imports = Object.values(files).map((file) => flat(file.imports));
    expect(Object.values(table.chunks).map((file) => file.imports)).toEqual(imports);
    for (const [name, { hash }] of Object.entries(table.chunks))
      expect(sri(readFileSync(join(to, name)))).toBe(hash);
    expect(readFileSync(join(to, "define.js"), "utf8")).not.toMatch(/"\.\.?\//);
    // What the guard is for: it is asked first, with the URL the map gives, and what it refuses
    // is not imported.
    expect(run(to, guarded)).toEqual({
      paidiaModuleUrl: `${prefix}define.js`,
      before: ["lazy", null],
      asked: [[`${prefix}${lazy}`]],
      after: "refused",
    });
  });

  const page = 'import { policy } from "./policy.ts"; export const page = () => policy;';
  const sides = {
    "packages/sandbox/network/page.ts": page,
    "packages/sandbox/network/policy.ts": 'export const policy = ["connect-src"];',
    "packages/sandbox/network/validate.ts": "export const validate = (x: unknown) => x;",
    "packages/sandbox/frame/policy.ts": "export const frame = [1];",
  };
  const network = (name: string) => `"./packages/sandbox/network/${name}.ts"`;

  test("passes a switch whose page side loads by its own import()", async () => {
    const dir = await elementOf({
      ...sides,
      "define.ts": `import { validate } from ${network("validate")};
        import { frame } from "./packages/sandbox/frame/policy.ts";
        export const go = () => [validate, frame, import(${network("page")})];`,
    });
    expect(() => checkPinned(dir)).not.toThrow();
  });

  test.each([
    [
      "an import() of a computed specifier",
      { "define.ts": 'export const go = (x: string) => import("./" + x);' },
      /define\.js: import\(.*\) cannot be pinned/,
    ],
    [
      "a switch's page side that an entry imports",
      { ...sides, "define.ts": `export { policy } from ${network("policy")};` },
      /define\.js loads .*network\/policy\.ts: the page side of a sandbox switch/,
    ],
    [
      "a switch's page side that another lazy module imports",
      { ...sides, "lazy.ts": `export { policy as lazy } from ${network("policy")};` },
      /lazy-.*\.js loads .*network\/policy\.ts: the page side of a sandbox switch/,
    ],
    [
      "a file of a switch's page side that an import() names in place of its page.ts",
      { ...sides, "define.ts": `export const go = () => import(${network("policy")});` },
      /policy-.*\.js is .*network\/policy\.ts: .* is loaded as its page\.ts/,
    ],
  ])("fails the build for %s", async (_, files, message) => {
    await expect(built(files)).rejects.toThrow(message);
  });
});

describe("the check of the files on disk", () => {
  /**
   * A build whose `define.js` is `edit`ed on disk, with the hash of its new text in the table: the
   * build's own directory, or its mapped one.
   */
  async function edited(edit: (code: string) => string, map = true): Promise<string> {
    const cdn = await built();
    const dir = map ? mappedOf(cdn) : join(cdn, "element");
    const code = edit(readFileSync(join(dir, "define.js"), "utf8"));
    const table = tableOf(dir);
    (table.chunks["define.js"] as { hash: string }).hash = sri(code);
    writeFileSync(join(dir, "define.js"), code);
    writeFileSync(join(dir, "chunks.json"), JSON.stringify(table));
    return dir;
  }
  /** The mapped specifier of the lazy file, in its quotes (its directory is `$1`). */
  const LAZY = /"(file:[^"]+\/)lazy-[^"]+"/g;
  const lazyFile = (code: string) => /"file:[^"]+\/lazy-[^"]+"/.exec(code)?.[0];

  test("reads the built form, in any quotes", async () => {
    const dir = await edited((code) => code.replaceAll(LAZY, (m) => `'${m.slice(1, -1)}'`));
    expect(() => checkPinned(dir)).not.toThrow();
  });

  test.each([
    ["an import() without the guard", (c: string) => `${c}\nimport(${lazyFile(c)});`],
    ["an import() of a computed specifier", (c: string) => `${c}\nconst u = "x"; import(u);`],
    [
      "a guard that is asked for another file",
      (c: string) => c.replace(/resolve\("file:[^"]+\/lazy-[^"]+"\)/, 'resolve("./loader.js")'),
    ],
    [
      "a guard that nothing waits for",
      (c: string) => c.replace("Promise.resolve(", "Promise.all("),
    ],
    [
      "a lazy import of a file the table does not list",
      (c: string) => c.replaceAll(LAZY, '"$1other.js"'),
    ],
    [
      "a lazy import of a name that every object has",
      (c: string) => c.replaceAll(LAZY, '"$1constructor"'),
    ],
    [
      "a lazy import relative to the file's own address",
      (c: string) => c.replaceAll(LAZY, (m) => `"./${m.slice(1, -1).split("/").pop()}"`),
    ],
  ])("refuses in the mapped directory %s", async (_, edit) => {
    const dir = await edited(edit);
    expect(() => checkPinned(dir)).toThrow(
      /define\.js: import\(.*\) is not a listed file behind the loader's guard/,
    );
  });

  test("refuses in the element directory an import() of a file the table does not list", async () => {
    const dir = await edited((c) => `${c}\nimport("./other.js");`, false);
    expect(() => checkPinned(dir)).toThrow(
      /define\.js: import\("\.\/other\.js"\) is not a listed file/,
    );
  });

  test.each([
    ["a file the table does not list", "./other.js", false],
    ["another origin", "https://evil.example/a.js", false],
    ["a listed file its entry leaves out", "./loader.js", false],
    ["a listed file, relative to its own address, in the mapped directory", "./loader.js", true],
    ["another origin, in the mapped directory", "https://evil.example/a.js", true],
  ])("refuses a static import of %s", async (_, specifier, map) => {
    const dir = await edited((code) => `import "${specifier}";${code}`, map);
    expect(() => checkPinned(dir)).toThrow(
      `define.js imports ${specifier}, which the chunk table does not list for it`,
    );
  });

  test("refuses an import cycle in the mapped directory, which the loader could not load checked", async () => {
    const dir = mappedOf(await built());
    const table = tableOf(dir);
    const define = table.chunks["define.js"] as { imports: string[] };
    const first = define.imports[0] as string;
    (table.chunks[first] as { imports: string[] }).imports.push("define.js");
    writeFileSync(join(dir, "chunks.json"), JSON.stringify(table));
    expect(() => checkPinned(dir)).toThrow(`an import cycle: ${first} -> define.js -> ${first}`);
  });

  test("refuses bytes that are not those of their hash", async () => {
    const dir = await elementOf();
    writeFileSync(join(dir, "loader.js"), "export const load = 1;\n");
    expect(() => checkPinned(dir)).toThrow("loader.js differs from its hash");
  });

  test("refuses every file that is in no table, and takes a sheet", async () => {
    const dir = await elementOf();
    writeFileSync(join(dir, "static.css"), "a {}\n");
    expect(() => checkPinned(dir)).not.toThrow();
    mkdirSync(join(dir, "workers"));
    const strays = [
      "STRAY.JS",
      "stray.js",
      "stray.mjs",
      "toString",
      "workers/stray.js",
      "../chunks/stray-AAAAAAAA.js",
    ];
    for (const name of strays) writeFileSync(join(dir, name), "export {};\n");
    for (const name of strays)
      expect(() => checkPinned(dir)).toThrow(`${name} is not in the chunk table`);
  });
});

// A host has a browser keep `chunks/` for a year, and ask for `element/` again (docs/plan.md D218).
test("a file with a hash in its name is in chunks/ alone, and no other is there", async () => {
  const dir = await elementOf();
  const table = tableOf(dir);
  const names = Object.keys(table.chunks);
  const lazy = names.find((name) => name.includes("/lazy-")) as string;
  const moved = { "lazy-AAAAAAAA.js": lazy, "../chunks/loader.js": "loader.js" };
  for (const [to, from] of Object.entries(moved)) {
    writeFileSync(join(dir, to), readFileSync(join(dir, from)));
    table.chunks[to] = table.chunks[from] as ChunkTable["chunks"][string];
  }
  writeFileSync(join(dir, "chunks.json"), JSON.stringify(table));
  expect(() => checkPinned(dir)).toThrow(
    /lazy-AAAAAAAA\.js belongs in chunks\/[\s\S]*\.\.\/chunks\/loader\.js has no hash in its name/,
  );
});

test("the elements' build preloads nothing: a preload would answer the checked load unchecked", async () => {
  const dir = join(root, "cdn");
  await buildElement(dir);
  const scripts = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) =>
    name.endsWith(".js"),
  );
  expect(scripts).toContain("element/define.js");
  // The loader alone names it: it refuses a page's preload without the table's hash.
  const preloads = scripts.filter((name) =>
    /modulepreload|__vitePreload/.test(readFileSync(join(dir, name), "utf8")),
  );
  expect(preloads).toEqual(["element/loader.js"]);
});
