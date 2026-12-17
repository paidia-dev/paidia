import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  boundaryProblems,
  ESCAPES,
  escapes,
  forbiddenImports,
  goldenList,
  identifiers,
  kernelExports,
  moduleEffects,
  normalize,
} from "./npm-check.ts";
import {
  moduleExports,
  names,
  PACKAGES,
  packageOfTarball,
  publishing,
  rewriteImports,
  root,
  trainTarballs,
} from "./npm-common.ts";
import { coreExports, EXPORTS, targets } from "./npm-exports.ts";

const temp = mkdtempSync(join(tmpdir(), "npm-check-test-"));
afterAll(() => rmSync(temp, { recursive: true }));

/** A package directory under `temp` with `files` (path to text). */
function fixture(name: string, files: Record<string, string>) {
  const dir = join(temp, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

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
  it("lets only the Solid package import Solid, and nothing import axe", () => {
    const solid = 'import { createSignal } from "solid-js";\nimport("@solidjs/web");';
    expect(forbiddenImports(true, solid)).toEqual([]);
    expect(forbiddenImports(false, solid)).toEqual(["solid-js", "@solidjs/web"]);
    expect(forbiddenImports(false, 'export * from "@solidjs/web/x";')).toEqual(["@solidjs/web/x"]);
    expect(forbiddenImports(true, 'import "axe-core";')).toEqual(["axe-core"]);
    expect(forbiddenImports(false, 'import x from "../core/index.js";')).toEqual([]);
  });
});

describe("boundaryProblems (D148)", () => {
  const manifest = {
    name: "@paidia/react",
    license: "MIT OR Apache-2.0",
    peerDependencies: { react: ">=19", "@paidia/core": "^1.0.0" },
  };

  it("passes a package that imports its own files, its peers, itself and Node", () => {
    const dir = fixture("good", {
      "dist/index.js":
        'import "./a.js";\nimport { createElement } from "react";\nexport * from "@paidia/react/server";\nimport("@paidia/core/element/define");\nimport "node:fs";',
      "dist/index.d.ts":
        '/// <reference types="node" />\nimport type { PaidiaPlaygroundElement } from "@paidia/core/element";',
      "dist/a.js": "export {};",
      "dist/C.svelte": '<script lang="ts">\n  import { adopt } from "./a.js";\n</script>',
      "dist/P.astro":
        '---\nimport config from "virtual:paidia";\nimport "@paidia/core/static";\n---\n<p />',
    });
    expect(boundaryProblems(dir, manifest)).toEqual([]);
  });

  it("fails a relative import that leaves the package, in each kind of file", () => {
    const dir = fixture("crossing", {
      "dist/index.js": 'import "../../element/define.js";',
      "dist/index.d.ts": 'export type { Item } from "../../element/generated/elements.js";',
      "dist/C.svelte": '<script>\n  import x from "../../../core/x.js";\n</script>',
      "dist/P.astro": '---\nimport { fencesFor } from "../../markdown/remark.js";\n---',
    });
    expect(boundaryProblems(dir, manifest)).toEqual([
      "dist/C.svelte: ../../../core/x.js leaves the package",
      "dist/P.astro: ../../markdown/remark.js leaves the package",
      "dist/index.d.ts: ../../element/generated/elements.js leaves the package",
      "dist/index.js: ../../element/define.js leaves the package",
    ]);
  });

  it("fails a bare import the package does not declare, a framework in the core too", () => {
    const dir = fixture("undeclared", {
      "dist/index.js": 'import "preact";\nimport "@paidia/protocol/schema";',
    });
    expect(boundaryProblems(dir, manifest)).toEqual([
      "dist/index.js: imports preact, which the package does not declare",
      "dist/index.js: imports @paidia/protocol, which the package does not declare",
    ]);
    const core = fixture("core-framework", { "dist/core/x.js": 'import "vue";' });
    expect(boundaryProblems(core, { name: "@paidia/core", license: "" })).toEqual([
      "dist/core/x.js: imports vue, which the package does not declare",
    ]);
  });
});

describe("escapes (D148)", () => {
  /** A copy of the core with its exports as given, in a `node_modules` under `temp`. */
  const install = (name: string, exports: Record<string, unknown>) => {
    const site = join(temp, name);
    fixture(`${name}/node_modules/@paidia/core`, {
      "package.json": JSON.stringify({ name: "@paidia/core", type: "module", exports }),
      "locales/en.js": "export default {};",
      "themes/ink.css": "a {}",
      "cdn/embed.js": "export {};",
      "dist/kernel/config.js": "export {};",
      "dist/kernel/index.js": "export {};",
      "dist/kernel/x.css": "a {}",
    });
    return site;
  };

  it("finds the paths that a pattern export let esbuild take, and Node refused", async () => {
    const site = install("patterns", {
      "./locales/*": "./locales/*.js",
      "./cdn/*": "./cdn/*",
      "./themes/*.css": "./themes/*.css",
    });
    expect(await escapes(site, ESCAPES)).toEqual({ node: [], esbuild: [...ESCAPES] });
  });

  it("finds none with each file named, as the core's exports are", async () => {
    const tags = ["en"];
    const site = install("listed", coreExports(tags, ["ink.css"]));
    expect(await escapes(site, ESCAPES)).toEqual({ node: [], esbuild: [] });
    expect(Object.keys(coreExports(tags, ["ink.css"])).filter((k) => k.includes("*"))).toEqual([]);
  });
});

describe("tsconfig.json's paths (D148)", () => {
  it("name each script the core exports by its source, so this repository imports itself by name", () => {
    const wanted = Object.fromEntries(
      Object.entries(EXPORTS).flatMap(([key, value]) => {
        const js = targets(value).find((t) => /^\.\/dist\/.+\.js$/.test(t));
        return js === undefined
          ? []
          : [[`${names.core}${key.slice(1)}`, [`./packages/${js.slice(7, -3)}.ts`]]];
      }),
    );
    const config = JSON.parse(readFileSync(join(root, "tsconfig.json"), "utf8"));
    expect(config.compilerOptions.paths).toEqual(wanted);
  });
});

describe("the table of packages (D148)", () => {
  it("has twelve packages, one Nix output each, and names each tarball", () => {
    expect(PACKAGES.map((p) => names[p.id])).toHaveLength(12);
    expect(new Set(PACKAGES.map((p) => p.output)).size).toBe(12);
    expect(packageOfTarball("paidia-core-1.0.0-rc.0.tgz")).toBe("core");
    expect(packageOfTarball("paidia-react-1.0.0.tgz")).toBe("react");
    expect(packageOfTarball("paidia-1.0.0.tgz")).toBeUndefined();
  });

  it("publishes each package in public, from its directory of the repository", () => {
    for (const p of PACKAGES) {
      const { repository, publishConfig } = publishing(p.id);
      expect(publishConfig).toEqual({ access: "public" });
      expect(repository).toEqual({
        type: "git",
        url: "git+https://github.com/paidia-dev/paidia.git",
        directory: expect.stringMatching(/^packages\/[a-z/]+$/),
      });
      expect(existsSync(join(root, repository.directory))).toBe(true);
    }
  });

  it("is lib.npmOverrides' list of packages (modules/consumer-lib.nix)", () => {
    const nix = readFileSync(join(root, "modules", "consumer-lib.nix"), "utf8");
    const list = /packageNames = \[([^\]]*)\];/.exec(nix)?.[1] ?? "";
    expect([...list.matchAll(/"([a-z-]+)"/g)].map((m) => m[1])).toEqual(PACKAGES.map((p) => p.id));
    for (const p of PACKAGES) expect(p.output).toBe(`npm-${p.id}`);
  });

  it("gives the release workflow each train's tarballs, and fails for a missing one", () => {
    const files = PACKAGES.map(
      (p) => `${names[p.id].replace("@", "").replace("/", "-")}-1.0.0.tgz`,
    );
    const framework = trainTarballs("framework", files);
    expect(framework.ok && framework.files.length).toBe(10);
    expect(trainTarballs("protocol", files)).toEqual({
      ok: true,
      files: ["paidia-protocol-1.0.0.tgz", "paidia-worker-1.0.0.tgz"],
    });
    expect(trainTarballs("framework", files.slice(1))).toEqual({
      ok: false,
      missing: "@paidia/core",
    });
    const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
    expect(workflow).toContain('node packages/build/npm-common.ts train "$TRAIN" tarballs');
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
    for (const p of PACKAGES) expect(kernelExports(p.exports ?? {})).toEqual([]);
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
