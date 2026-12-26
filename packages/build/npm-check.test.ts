import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  barePaths,
  boundaryProblems,
  declaredVersions,
  ESCAPES,
  escapes,
  exportProblems,
  floorOf,
  forbiddenImports,
  goldenList,
  identifiers,
  installProblems,
  isNodeOnly,
  kernelExports,
  listedExports,
  manifestFiles,
  moduleEffects,
  nodeImports,
  noticeProblems,
  normalize,
  outsideSemverProblems,
  peerFloorProblems,
  scripts,
  thirdPartyImports,
} from "./npm-check.ts";
import {
  bundledLicences,
  names,
  OUTSIDE_SEMVER,
  PACKAGES,
  packageOfTarball,
  publishing,
  rewriteImports,
  root,
  row,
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

it("a package runs nothing at an install and bundles no other", () => {
  expect(installProblems({ name: "a", dependencies: {} })).toEqual([]);
  expect(installProblems({ scripts: { postinstall: "node x.js" } })).toEqual([
    "package.json has scripts",
  ]);
  expect(installProblems({ bundleDependencies: ["b"], bundledDependencies: true })).toHaveLength(2);
});

describe("rewriteImports", () => {
  it("names the scoped packages for the protocol layer's relative imports", () => {
    expect(rewriteImports("export * from '../../protocol/text.ts';")).toBe(
      "export * from '@paidia/protocol/internal';",
    );
    expect(rewriteImports('import("../worker/index.js")')).toBe('import("@paidia/worker")');
    // Every module of the layer, whatever its name: the core's package holds none of them.
    for (const file of readdirSync(join(root, "packages", "protocol")))
      if (/^(?!.*\.test\.ts$).*\.ts$/.test(file) && file !== "public.ts")
        expect(rewriteImports(`import "../protocol/${file}";`)).toBe(
          'import "@paidia/protocol/internal";',
        );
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

  it("fails a sibling's subpath outside the semver guarantee under a range that is not exact (D150)", () => {
    const files = {
      "dist/index.js": 'import "@paidia/protocol/internal";',
      "dist/index.d.ts": 'export type { X } from "@paidia/core/fences";',
    };
    const dir = fixture("outside", files);
    const caret = {
      name: "@paidia/astro",
      license: "",
      dependencies: { "@paidia/protocol": "^1.0.0" },
      peerDependencies: { "@paidia/core": "^1.0.0" },
    };
    expect(outsideSemverProblems(dir, caret)).toEqual([
      "imports @paidia/core/fences under ^1.0.0: give @paidia/core its exact version",
      "imports @paidia/protocol/internal under ^1.0.0: give @paidia/protocol its exact version",
    ]);
    const exact = {
      ...caret,
      dependencies: { "@paidia/protocol": "1.0.0-rc.0" },
      peerDependencies: { "@paidia/core": "1.0.0" },
    };
    expect(outsideSemverProblems(dir, exact)).toEqual([]);
  });

  it("fails a bare import the package does not declare, a framework in the core too", () => {
    const dir = fixture("undeclared", {
      "dist/index.js": 'import "preact";\nimport "@paidia/protocol/internal";',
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
      const { homepage, bugs, repository, publishConfig } = publishing(p.id);
      expect([homepage, bugs]).toEqual([
        "https://github.com/paidia-dev/paidia#readme",
        "https://github.com/paidia-dev/paidia/issues",
      ]);
      expect(publishConfig).toEqual({ access: "public" });
      expect(repository).toEqual({
        type: "git",
        url: "git+https://github.com/paidia-dev/paidia.git",
        directory: expect.stringMatching(/^packages\/[a-z/]+$/),
      });
      expect(existsSync(join(root, repository.directory))).toBe(true);
    }
  });

  it("finds a document that a README names by a path alone", () => {
    const address = "[a.md](https://github.com/paidia-dev/paidia/blob/main/docs/a.md)";
    expect(barePaths(`See ${address}, the repository's docs/b.md and [c](docs/c.md#d).`)).toEqual([
      "docs/b.md",
      "docs/c.md",
    ]);
    expect(barePaths("docs/b.md docs/c.md", ["docs/c.md"])).toEqual(["docs/b.md"]);
  });

  it("builds each package as the flake output npm-<id>, which modules/npm.nix reads", () => {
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
      'import { object } from "@paidia/protocol/internal";\nobject({});',
      'import * as i0 from "@angular/core";\ni0.ɵɵngDeclareClassMetadata({});',
    ])
      expect(moduleEffects(code)).toEqual([]);
  });
});

describe("the check's helpers", () => {
  it("names chunks without their hash", () => {
    expect(normalize("cdn/chunks/editor-Cj3AR-B9.js")).toBe("cdn/chunks/editor-HASH.js");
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

describe("the exports of each package (D150)", () => {
  it("lists a scoped package's exports in its row, the protocol's schemas beside them", () => {
    expect(listedExports("protocol", ["schemas/items.v1.json", "index.js"])).toEqual([
      ".",
      "./internal",
      "./schemas/items.v1.json",
    ]);
    expect(listedExports("remote", [])).toEqual([".", "./testing"]);
    expect(listedExports("core", [])).toBeUndefined();
  });

  it("fails an export the row does not list, and a listed one the package lacks", () => {
    expect(exportProblems([".", "./internal"], { ".": "x", "./schema": "y" })).toEqual([
      "export ./schema is not listed in PACKAGES",
      "listed export ./internal is missing",
    ]);
    expect(exportProblems(["."], { ".": "x" })).toEqual([]);
  });

  it("names the subpaths outside the semver guarantee, each an export, and each in the docs", () => {
    for (const { id, subpath } of OUTSIDE_SEMVER) {
      const exported = id === "core" ? Object.keys(EXPORTS) : Object.keys(row(id).exports ?? {});
      expect(exported).toContain(subpath);
      const doc = readFileSync(join(root, "docs", "frameworks.md"), "utf8");
      expect(doc).toContain(`${names[id]}${subpath.slice(1)}`);
    }
  });

  it("imports the protocol layer's modules as the internal subpath, its root as the package", () => {
    expect(rewriteImports('import { a } from "../protocol/public.js";')).toBe(
      'import { a } from "@paidia/protocol";',
    );
    expect(rewriteImports('import { a } from "../../protocol/schema.ts";')).toBe(
      'import { a } from "@paidia/protocol/internal";',
    );
    expect(rewriteImports('import { a } from "../protocol/index.js";')).toBe(
      'import { a } from "@paidia/protocol/internal";',
    );
  });
});

describe("what the docs tell a user to run (D150)", () => {
  it("is a bin or an export of a package, never a file of its dist/", () => {
    for (const doc of readdirSync(join(root, "docs")).filter(
      (f) => f.endsWith(".md") && f !== "migrating.md" && f !== "plan.md",
    ))
      expect(readFileSync(join(root, "docs", doc), "utf8"), doc).not.toMatch(
        /node_modules\/@paidia\/[a-z-]+\/dist/,
      );
    const guide = readFileSync(join(root, "docs", "guide.md"), "utf8");
    expect(guide).toContain("paidia test-server");
  });
});

describe("Node-only exports (D148)", () => {
  it("finds the modules of Node's a script imports, through its own files and lazily", () => {
    const dir = fixture("node-imports", {
      "dist/a.js": 'import "./b.js";\nimport { x } from "react";',
      "dist/b.js": 'export const load = () => import("node:fs");\nexport * from "./c.js";',
      "dist/c.js": 'import { join } from "node:path";\nimport "./a.js";',
      "dist/pure.js": 'import "./c2.js";',
      "dist/c2.js": "export {};",
    });
    expect(nodeImports(dir, "./dist/a.js")).toEqual(["node:fs", "node:path"]);
    expect(nodeImports(dir, "./dist/pure.js")).toEqual([]);
  });

  it("is `types` first and `node` alone", () => {
    expect(isNodeOnly({ types: "./a.d.ts", node: "./a.js" })).toBe(true);
    expect(isNodeOnly({ types: "./a.d.ts", node: "./a.js", default: "./a.js" })).toBe(false);
    expect(isNodeOnly({ node: "./a.js", types: "./a.d.ts" })).toBe(false);
    expect(isNodeOnly("./a.js")).toBe(false);
  });

  it("takes the script of each export, a stylesheet or a catalogue aside", () => {
    expect(
      scripts({
        ".": "./dist/a.js",
        "./x": { types: "./dist/x.d.ts", node: "./dist/x.js" },
        "./s": "./dist/s.css",
        "./e": "./cdn/embed.js",
      }),
    ).toEqual([
      [".", "./dist/a.js"],
      ["./x", "./dist/x.js"],
    ]);
  });

  it("names the core's Node-only exports as such, which the packed package is held to", () => {
    for (const key of ["./build", "./serve", "./vite", "./remark", "./fences", "./exercises"])
      expect(isNodeOnly(EXPORTS[key as keyof typeof EXPORTS]), key).toBe(true);
    for (const key of [".", "./data", "./element", "./static", "./headers", "./loader"])
      expect(isNodeOnly(EXPORTS[key as keyof typeof EXPORTS]), key).toBe(false);
  });
});

describe("the notices of bundled code (D150)", () => {
  const notice = {
    name: "crelt",
    version: "1.0.7",
    identifier: "MIT",
    text: "MIT License",
    files: ["element/a.js"],
  };

  it("finds the packages a script imports by name, through its own files", () => {
    const dir = fixture("third-party", {
      "dist/a.js":
        'import "./b.js";\nimport "@codemirror/state";\nimport "@paidia/protocol/internal";',
      "dist/b.js": 'import "marked";\nimport "marked/x";\nimport "node:fs";\nimport "crelt";',
    });
    expect(thirdPartyImports(dir, "./dist/a.js")).toEqual(["@codemirror/state", "crelt", "marked"]);
  });

  it("holds each package to its text, its section and its files, and the imports to the list", () => {
    const dir = fixture("notices", { "cdn/element/a.js": "export {};" });
    const markdown = "## crelt 1.0.7 (MIT)\n";
    expect(noticeProblems(dir, "cdn", [notice], markdown, ["crelt"])).toEqual([]);
    expect(noticeProblems(dir, "cdn", [notice], markdown, ["crelt", "marked"])).toEqual([
      "cdn/licenses.json lacks marked, which the scripts import",
    ]);
    expect(
      noticeProblems(dir, "cdn", [{ ...notice, text: " ", files: ["chunks/gone.js"] }], "", [
        "crelt",
      ]),
    ).toEqual([
      "cdn/licenses.json: crelt has no licence text",
      "cdn/licenses.md has no section for crelt 1.0.7",
      "cdn/licenses.json: crelt is in cdn/chunks/gone.js, not in the package",
    ]);
  });

  it("annotates each script with its own licence and the bundled ones", () => {
    expect(
      bundledLicences("cdn", [
        { identifier: "MIT", files: ["chunks/a.js", "element/b.js"] },
        { identifier: "MIT", files: ["element/b.js"] },
      ]),
    ).toEqual([
      { path: ["cdn/chunks/a.js", "cdn/element/b.js"], license: "(MIT OR Apache-2.0) AND MIT" },
    ]);
  });
});

describe("peer floors (D148)", () => {
  it("reads a floor", () => {
    expect(floorOf(">=22")).toEqual([22, 0, 0]);
    expect(floorOf(">=5.7")).toEqual([5, 7, 0]);
    expect(floorOf("^5")).toBeUndefined();
  });

  it("holds an Angular peer between the declarations' major and their version", () => {
    const declared = declaredVersions([
      'i0.ɵɵngDeclareComponent({ minVersion: "17.1.0", version: "22.3.3" });',
      'const version: "9.9.9" = 1;',
    ]);
    expect(declared).toEqual(["22.3.3"]);
    expect(peerFloorProblems({ "@angular/core": ">=22" }, declared, [])).toEqual([]);
    expect(peerFloorProblems({ "@angular/core": ">=19" }, declared, [])).toEqual([
      "peer @angular/core >=19 is below the declarations' major 22",
    ]);
    expect(peerFloorProblems({ "@angular/core": ">=22.4" }, declared, [])).toEqual([
      "peer @angular/core >=22.4 is above the declarations' 22.3.3",
    ]);
  });

  it("holds a peer at the release of the newest API the package uses", () => {
    const uses = ["import { createSubscriber } from 'svelte/reactivity';"];
    expect(peerFloorProblems({ svelte: ">=5" }, [], uses)).toEqual([
      "peer svelte >=5 is below 5.7.0, which has createSubscriber",
    ]);
    expect(peerFloorProblems({ svelte: ">=5.7" }, [], uses)).toEqual([]);
    expect(peerFloorProblems({ svelte: ">=5" }, [], ["export {};"])).toEqual([]);
    expect(peerFloorProblems({ svelte: "^5" }, [], uses)).toEqual([
      "peer svelte ^5 is not a floor (>=x.y)",
    ]);
    // A peer with no newest API in use, or no Angular, is not held to a floor.
    expect(peerFloorProblems({ "@codemirror/state": "^6.7.6" }, [], uses)).toEqual([]);
  });

  it("is what the table says", () => {
    expect(row("angular").frameworks).toEqual({ "@angular/core": ">=22" });
    expect(row("angular").optionalPeers).toEqual({ "@angular/forms": ">=22" });
    expect(row("svelte").frameworks).toEqual({ svelte: ">=5.7" });
  });
});

describe("custom-elements.json (D148)", () => {
  it("names each module's path and each module a declaration is in, for a check of the files", () => {
    const manifest = {
      modules: [
        {
          path: "dist/element/index.js",
          exports: [{ declaration: { name: "A", module: "dist/element/index.js" } }],
        },
      ],
    };
    expect(manifestFiles(manifest)).toEqual(["dist/element/index.js"]);
    expect(manifestFiles({ modules: [{ path: "a.js", name: "not.js" }] })).toEqual(["a.js"]);
  });
});
