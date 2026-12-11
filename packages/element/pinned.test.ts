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
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, test } from "vitest";
import { buildElement } from "./build.ts";
import { type ChunkTable, GUARD, sri } from "./chunks.ts";
import { checkPinned, pinned } from "./pinned.ts";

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

/** Builds `FILES` and `files`, minified as the elements are; returns the directory written. */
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
        output: { entryFileNames: "[name].js", chunkFileNames: "[name]-[hash].js", minify: true },
      },
    },
  });
  return join(dir, "out");
}

const tableOf = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "chunks.json"), "utf8")) as ChunkTable;

describe("the plugin", () => {
  test("puts a lazy import behind the guard and pins every script with its static imports", async () => {
    const dir = await built();
    const { chunks } = tableOf(dir);
    const [define, lazy, loader, shared, ...others] = Object.keys(chunks);
    expect([define, loader, others]).toEqual(["define.js", "loader.js", []]);
    expect(lazy).toMatch(/^lazy-/);
    expect(chunks["define.js"]?.imports).toEqual([shared]);
    expect(chunks[lazy as string]?.imports).toEqual([shared]);
    for (const [name, { hash }] of Object.entries(chunks))
      expect(sri(readFileSync(join(dir, name)))).toBe(hash);
    expect(() => checkPinned(dir)).not.toThrow();

    // What the guard is for: it is asked first, and what it refuses is not imported.
    const run = join(dir, "run.mjs");
    writeFileSync(
      run,
      `import { go, paidiaModuleUrl } from "./define.js";
       const before = await go();
       const asked = [];
       globalThis[Symbol.for("${GUARD}")] = async (...args) => {
         asked.push(args);
         throw new Error("refused");
       };
       const after = await go().catch((error) => error.message);
       console.log(JSON.stringify({ paidiaModuleUrl, before, asked, after }));`,
    );
    const url = pathToFileURL(join(dir, "define.js")).href;
    expect(JSON.parse(execFileSync(process.execPath, [run], { encoding: "utf8" }))).toEqual({
      paidiaModuleUrl: url,
      before: ["lazy", null],
      asked: [[`./${lazy}`, url]],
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
    const dir = await built({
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
  /** A build whose `define.js` is `edit`ed on disk, with the hash of its new text in the table. */
  async function edited(edit: (code: string) => string): Promise<string> {
    const dir = await built();
    const code = edit(readFileSync(join(dir, "define.js"), "utf8"));
    const table = tableOf(dir);
    (table.chunks["define.js"] as { hash: string }).hash = sri(code);
    writeFileSync(join(dir, "define.js"), code);
    writeFileSync(join(dir, "chunks.json"), JSON.stringify(table));
    return dir;
  }
  const lazyFile = (code: string) => /\.\/lazy-[^`]+/.exec(code)?.[0];

  test("reads the built form, in any quotes", async () => {
    const dir = await edited((code) => code.replaceAll(/`(\.\/lazy[^`]+)`/g, "'$1'"));
    expect(() => checkPinned(dir)).not.toThrow();
  });

  test.each([
    ["an import() without the guard", (c: string) => `${c}\nimport("${lazyFile(c)}");`],
    ["an import() of a computed specifier", (c: string) => `${c}\nconst u = "x"; import(u);`],
    [
      "a guard that is asked for another file",
      (c: string) =>
        c.replace(/`\.\/lazy[^`]+`,\s*import\.meta\.url/, "`./loader.js`,import.meta.url"),
    ],
    [
      "a guard that nothing waits for",
      (c: string) => c.replace("Promise.resolve(", "Promise.all("),
    ],
    [
      "a lazy import of a file the table does not list",
      (c: string) => c.replaceAll(/`\.\/lazy[^`]+`/g, "`./other.js`"),
    ],
    [
      "a lazy import of a name that every object has",
      (c: string) => c.replaceAll(/`\.\/lazy[^`]+`/g, "`./constructor`"),
    ],
  ])("refuses %s", async (_, edit) => {
    const dir = await edited(edit);
    expect(() => checkPinned(dir)).toThrow(
      /define\.js: import\(.*\) is not a listed file behind the loader's guard/,
    );
  });

  test.each([
    ["a file the table does not list", "./other.js"],
    ["another origin", "https://evil.example/a.js"],
    ["a listed file its entry leaves out", "./loader.js"],
  ])("refuses a static import of %s", async (_, specifier) => {
    const dir = await edited((code) => `import "${specifier}";${code}`);
    expect(() => checkPinned(dir)).toThrow(
      `define.js imports ${specifier}, which the chunk table does not list for it`,
    );
  });

  test("refuses bytes that are not those of their hash", async () => {
    const dir = await built();
    writeFileSync(join(dir, "loader.js"), "export const load = 1;\n");
    expect(() => checkPinned(dir)).toThrow("loader.js differs from its hash");
  });

  test("refuses every file that is in no table, and takes a sheet", async () => {
    const dir = await built();
    writeFileSync(join(dir, "static.css"), "a {}\n");
    expect(() => checkPinned(dir)).not.toThrow();
    mkdirSync(join(dir, "workers"));
    const strays = ["STRAY.JS", "stray.js", "stray.mjs", "toString", "workers/stray.js"];
    for (const name of strays) writeFileSync(join(dir, name), "export {};\n");
    for (const name of strays)
      expect(() => checkPinned(dir)).toThrow(`${name} is not in the chunk table`);
  });
});

test("the elements' build preloads nothing: a preload would answer the checked load unchecked", async () => {
  const dir = join(root, "element");
  await buildElement(dir);
  const scripts = readdirSync(dir).filter((name) => name.endsWith(".js"));
  expect(scripts).toContain("define.js");
  // The loader alone names it: it refuses a page's preload without the table's hash.
  const preloads = scripts.filter((name) =>
    /modulepreload|__vitePreload/.test(readFileSync(join(dir, name), "utf8")),
  );
  expect(preloads).toEqual(["loader.js"]);
});
