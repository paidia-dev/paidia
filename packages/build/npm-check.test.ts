import { describe, expect, it } from "vitest";
import {
  forbiddenImports,
  goldenList,
  identifiers,
  kernelExports,
  moduleEffects,
  normalize,
} from "./npm-check.ts";
import { moduleExports, rewriteImports } from "./npm-common.ts";
import { EXPORTS, targets } from "./npm-exports.ts";

describe("rewriteImports", () => {
  it("names the scoped packages for the protocol layer's relative imports", () => {
    expect(rewriteImports('import { a } from "../protocol/index.js";')).toBe(
      'import { a } from "@paidia/protocol";',
    );
    expect(rewriteImports("export * from '../../protocol/text.ts';")).toBe(
      "export * from '@paidia/protocol/text';",
    );
    expect(rewriteImports('import("../worker/index.js")')).toBe('import("@paidia/worker")');
  });

  it("leaves every other import as it is", () => {
    for (const line of [
      'import "./protocol-x.js";',
      'import x from "../core/index.js";',
      'import x from "node:worker_threads";',
      'import x from "../protocol/sub/deep.js";',
    ])
      expect(rewriteImports(line)).toBe(line);
  });
});

describe("forbiddenImports", () => {
  it("lets only the Solid wrapper import Solid, and nothing import axe", () => {
    const solid = 'import { createSignal } from "solid-js";\nimport("@solidjs/web");';
    expect(forbiddenImports("dist/adapters/solid/index.js", solid)).toEqual([]);
    expect(forbiddenImports("cdn/element/chunk.js", solid)).toEqual(["solid-js", "@solidjs/web"]);
    expect(forbiddenImports("dist/core/a.js", 'export * from "@solidjs/web/x";')).toEqual([
      "@solidjs/web/x",
    ]);
    expect(forbiddenImports("dist/astro/index.js", 'await import("@solidjs/web");')).toEqual([
      "@solidjs/web",
    ]);
    expect(forbiddenImports("dist/adapters/solid/a.js", 'import "axe-core";')).toEqual([
      "axe-core",
    ]);
    expect(forbiddenImports("dist/core/a.js", 'import x from "../core/index.js";')).toEqual([]);
  });
});

describe("moduleEffects", () => {
  it("finds what a module does to another one when it loads", () => {
    for (const effect of [
      "define(Thing);",
      "shared.gate = gate;",
      "for (const x of list) freeze(x);",
      "if (!registry.has(x)) registry.add(x);",
    ])
      expect(moduleEffects(`import { a } from "./a.js";\nconst b = a();\n${effect}`)).toEqual([
        effect,
      ]);
  });

  it("passes a module that only declares, a tool's own run and a schema with no name", () => {
    for (const code of [
      '"use client";\nexport const a = () => globalThis.x();',
      "export class A { static b = c(); }",
      "if (import.meta.main) run();",
      'import { object } from "@paidia/protocol/schema";\nobject({});',
      'import * as i0 from "@angular/core";\ni0.ɵɵngDeclareClassMetadata({});',
    ])
      expect(moduleEffects(code)).toEqual([]);
  });
});

describe("the check's helpers", () => {
  it("names chunks without their hash", () => {
    expect(normalize("cdn/element/editor-Cj3AR-B9.js")).toBe("cdn/element/editor-HASH.js");
    expect(normalize("cdn/element/define.js")).toBe("cdn/element/define.js");
    expect(normalize("dist/core/a-longname.js")).toBe("dist/core/a-longname.js");
  });

  it("lists files sorted, without declarations", () => {
    expect(goldenList(["b.js", "a.d.ts", "a.js"])).toEqual(["a.js", "b.js"]);
  });

  it("reads the licence identifiers a file declares", () => {
    const tag = ["SPDX", "License", "Identifier"].join("-");
    expect(identifiers(`// ${tag}: MIT OR Apache-2.0\nconst x = 1;`)).toEqual([
      "MIT OR Apache-2.0",
    ]);
    expect(identifiers("no header")).toEqual([]);
  });

  it("finds the files an export names", () => {
    expect(targets({ types: "./a.d.ts", default: "./a.js" })).toEqual(["./a.d.ts", "./a.js"]);
    expect(targets("./x.css")).toEqual(["./x.css"]);
  });

  it("finds an export of the kernel, and the package has none (D111)", () => {
    expect(
      kernelExports({
        "./kernel": "./dist/kernel/index.js",
        "./node": { node: "./dist/kernel/node.js", default: "./dist/core/index.js" },
        "./deep/*": "./dist/*",
        "./core": "./dist/core/index.js",
      }),
    ).toEqual(["./kernel", "./node", "./deep/*"]);
    expect(kernelExports(EXPORTS)).toEqual([]);
  });
});

describe("moduleExports", () => {
  it("exports the barrel as `.` and each other module as a subpath", () => {
    expect(Object.keys(moduleExports(["index", "text", "ansi"]))).toEqual([
      ".",
      "./text",
      "./ansi",
    ]);
  });
});
