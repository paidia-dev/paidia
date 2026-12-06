import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  guardDynamicImports,
  importsOf,
  inlineTinyChunks,
  sri,
  unguarded,
  writeChunkTable,
} from "./chunks.ts";
import { catalogueOf } from "./loader.ts";

const dir = () => mkdtempSync(join(tmpdir(), "chunks-"));

describe("the chunk graph", () => {
  it("tells static imports from dynamic ones", () => {
    const source =
      'import { a } from "./a-1.js";import "./b-2.js";export { c } from "./c-3.js";const x = () => import("./lazy-4.js");';
    expect(importsOf(source)).toEqual({
      static: ["./a-1.js", "./b-2.js", "./c-3.js"],
      dynamic: ["./lazy-4.js"],
    });
  });

  it("writes each module's SHA-384 and static imports, nothing else", () => {
    const d = dir();
    writeFileSync(join(d, "leaf.js"), "export const a = 1;\n");
    writeFileSync(join(d, "main.js"), 'import { a } from "./leaf.js";\nexport default a;\n');
    writeFileSync(join(d, "x.css"), "a{}");
    const table = writeChunkTable(d);
    expect(Object.keys(table.chunks)).toEqual(["leaf.js", "main.js"]);
    expect(table.chunks["main.js"]?.imports).toEqual(["leaf.js"]);
    expect(table.chunks["leaf.js"]?.hash).toBe(sri("export const a = 1;\n"));
    expect(JSON.parse(readFileSync(join(d, "chunks.json"), "utf8"))).toEqual(table);
  });

  it("reads minified code: every import on one line, a lazy one also imported statically", () => {
    const source =
      'import{a as e}from"./a-1.js";import{b as t}from"./b-2.js";export*from"./c-3.js";const n=()=>import(`./a-1.js`);';
    expect(importsOf(source)).toEqual({
      static: ["./a-1.js", "./b-2.js", "./c-3.js"],
      dynamic: ["./a-1.js"],
    });
  });

  it("takes no word inside a string for an import", () => {
    expect(importsOf('const k=["import","export"],m="exported from \'./x.js\'";').static).toEqual(
      [],
    );
  });

  it("wraps each lazy import in the guard once, leaving static imports alone", () => {
    const d = dir();
    const source = 'import "./s.js";\nconst go = () => import("./lazy.js");\n';
    writeFileSync(join(d, "m.js"), source);
    expect(guardDynamicImports(d)).toEqual(["m.js"]);
    const guarded = readFileSync(join(d, "m.js"), "utf8");
    expect(guarded).toContain('Symbol.for("paidia.guard")');
    expect(guarded).toContain('.then(() => import("./lazy.js"))');
    expect(guarded.startsWith('import "./s.js";')).toBe(true);
    // The rewritten module still lists the lazy chunk as dynamic, never as static.
    expect(importsOf(guarded).static).toEqual(["./s.js"]);
    expect(guardDynamicImports(d)).toEqual([]);
    expect(readFileSync(join(d, "m.js"), "utf8")).toBe(guarded);
  });
});

describe("what the table cannot pin fails the build (D88)", () => {
  /** A directory of `files`, guarded as the build guards it. */
  const built = (files: Record<string, string>) => {
    const d = dir();
    for (const [name, source] of Object.entries(files)) writeFileSync(join(d, name), source);
    guardDynamicImports(d);
    return d;
  };

  it("gives define.js its own URL, once", () => {
    const d = built({
      "define.js": 'export { a } from "./a.js";\n',
      "a.js": "export const a = 1;\n",
    });
    const source = readFileSync(join(d, "define.js"), "utf8");
    expect(source).toContain("export const paidiaModuleUrl = import.meta.url;");
    guardDynamicImports(d);
    expect(readFileSync(join(d, "define.js"), "utf8")).toBe(source);
    expect(Object.keys(writeChunkTable(d).chunks)).toEqual(["a.js", "define.js"]);
  });

  // The minifier writes a lazy import's specifier as a template literal.
  it.each([
    ["double quotes", '"./lazy.js"'],
    ["single quotes", "'./lazy.js'"],
    ["a template literal", "`./lazy.js`"],
  ])("guards a lazy import in %s and pins it", (_, literal) => {
    const d = built({
      "m.js": `import"./s.js";const go=()=>import(${literal}),k=1;`,
      "s.js": "export {};\n",
      "lazy.js": "export {};\n",
    });
    const source = readFileSync(join(d, "m.js"), "utf8");
    expect(source).toContain(
      `Promise.resolve(globalThis[Symbol.for("paidia.guard")]?.(${literal}, import.meta.url)).then(() => import(${literal}))`,
    );
    expect(importsOf(source)).toEqual({ static: ["./s.js"], dynamic: ["./lazy.js"] });
    expect(unguarded(d, ["lazy.js", "m.js", "s.js"])).toEqual([]);
    expect(writeChunkTable(d).chunks["m.js"]?.imports).toEqual(["s.js"]);
  });

  it("passes guarded lazy imports and the loader's own computed import", () => {
    const d = built({
      "m.js": 'import "./s.js";\nconst go = () => import("./lazy.js");\n',
      "s.js": "export {};\n",
      "lazy.js": "export {};\n",
      "loader.js": "export const f = (u) => import(/* @vite-ignore */ u);\n",
    });
    expect(unguarded(d, ["lazy.js", "loader.js", "m.js", "s.js"])).toEqual([]);
  });

  it.each([
    ["a computed import(", "const go = (u) => import(u);\n", /not behind the loader's guard/],
    ["a computed specifier", 'const go = (u) => import("./x-" + u);\n', /not behind/],
    [
      "an interpolated template literal",
      `const go = (u) => import(\`./x-\${u}.js\`);\n`,
      /not behind/,
    ],
    [
      "a template literal with an escape",
      "const go = () => import(`./x\\u002ejs`);\n",
      /not behind/,
    ],
    ["an import( written after the build", 'const go = () => import ("./x.js");\n', /not behind/],
    ["a static import of an unlisted file", 'import "./missing.js";\n', /\.\/missing\.js, which/],
    [
      "a static import from another origin",
      'import { a } from "https://evil.example/a.js";\n',
      /https:\/\/evil\.example\/a\.js, which/,
    ],
    ["a lazy import of an unlisted file", 'const go = () => import("./missing.js");\n', /missing/],
    [
      "a lazy import of an unlisted file, in a template literal",
      "const go = () => import(`./missing.js`);\n",
      /\.\/missing\.js, which/,
    ],
    [
      "a static import from another origin, after another import on the same line",
      'import"./m.js";import{a}from"https://evil.example/a.js";\n',
      /https:\/\/evil\.example\/a\.js, which/,
    ],
  ])("refuses %s", (_, source, message) => {
    const d = built({ "m.js": source });
    expect(() => writeChunkTable(d)).toThrow(message);
  });
});

describe("a message catalogue file", () => {
  it("is read as text, never run", () => {
    expect(catalogueOf('export default {"$lang":"de","run":"Ausführen"};\n')).toEqual({
      $lang: "de",
      run: "Ausführen",
    });
  });
});

describe("tiny chunks", () => {
  const tiny = "esc-AbCdEf12.js";
  const helper = "function e(e){return e.replaceAll(`<`,`&lt;`)}export{e as t};";

  it("merges a split under 1.1 kB with no import into each importer, under the importer's names", () => {
    const d = dir();
    writeFileSync(join(d, tiny), helper);
    writeFileSync(join(d, "a.js"), `import{t as Pe}from"./${tiny}";export const x=Pe("<");`);
    writeFileSync(join(d, "b-12345678.js"), `import{t as e}from"./${tiny}";export const y=e;`);
    expect(inlineTinyChunks(d)).toEqual([tiny]);
    expect(existsSync(join(d, tiny))).toBe(false);
    const a = readFileSync(join(d, "a.js"), "utf8");
    expect(a).toBe(
      `const{t:Pe}=(()=>{function e(e){return e.replaceAll(\`<\`,\`&lt;\`)}return{t:e}})();export const x=Pe("<");`,
    );
    expect(importsOf(a).static).toEqual([]);
    // The merged modules still pin: nothing refers to the removed file.
    expect(Object.keys(writeChunkTable(d).chunks)).toEqual(["a.js", "b-12345678.js"]);
  });

  it("leaves a chunk that is large, imports another, is imported lazily or in another form", () => {
    const d = dir();
    writeFileSync(join(d, "big-AbCdEf12.js"), `${helper}//${"x".repeat(1000)}`);
    writeFileSync(join(d, "dep-AbCdEf12.js"), `import"./other-12345678.js";${helper}`);
    writeFileSync(join(d, "lazy-AbCdEf12.js"), helper);
    writeFileSync(join(d, "side-AbCdEf12.js"), helper);
    writeFileSync(
      join(d, "m.js"),
      'import{t as a}from"./big-AbCdEf12.js";import{t as b}from"./dep-AbCdEf12.js";import{t as c}from"./lazy-AbCdEf12.js";import"./side-AbCdEf12.js";const g=()=>import("./lazy-AbCdEf12.js");',
    );
    expect(inlineTinyChunks(d)).toEqual([]);
  });
});
