// What an import of packages/ may name, held by `biome.json` and the no-*-import.grit rules beside
// this file: the kernel's wall (docs/plan.md D111), the layers (D132), a wrapper's imports (D87),
// the closed model (D137) and the npm packages' names (D148).
// One run of Biome, with the repository's own configuration, over files that hold only imports: no
// other test shows that a path is refused, and the wall is a part of the sandbox.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { lint, root, skipped } from "./lint.ts";

const packages = readdirSync(join(root, "packages"));

/** What each layer may import of this repository; `kernel` is its entry alone, but for the kernel. */
const LAYERS: Record<string, string[]> = {
  protocol: [],
  data: ["protocol"],
  worker: ["protocol"],
  sandbox: ["protocol"],
  frame: ["protocol"],
  kernel: ["protocol", "data", "frame", "sandbox"],
  core: ["protocol", "data"],
  view: ["protocol", "data", "core"],
  element: ["protocol", "data", "core", "view"],
};
const ENTRY = ["core", "view", "element"];

/** Other spellings of `../kernel/x.ts`, from a file `up` (`../`, `../../`) below `packages/`. */
const crooked = (up: string) => [
  `./${up}kernel/x.ts`,
  `${up}core/../kernel/x.ts`,
  `${up}./kernel/x.ts`,
  `${up}/kernel/x.ts`,
  `${up}../packages/kernel/x.ts`,
  `${up}../../../kernel/x.ts`,
  `${up}kernel/index.ts/../x.ts`,
  `${up}kernel`,
  "/packages/kernel/x.ts",
];

/** An `import()` of something other than a string literal: the other rules do not read it. */
const computed = ["void import(`../kernel/x.ts`);", "void import(name);"];

/** Each file with the paths it may import and the paths it may not. A row with a space is code. */
const files: Record<string, { passes: string[]; refused: string[] }> = {
  // Any package but the layers: all but the kernel's files.
  "packages/build/x.ts": {
    passes: [
      ...["../kernel/index.ts", "../element/x.ts", "./x.css?raw", "../../package.json"],
      'void import(/* why */ "./y.json", { with: { type: "json" } });',
    ],
    refused: [
      ...["../kernel/x.ts", "../kernel/node.ts", "react", ...crooked("../"), ...computed],
      // The core imports its own files by their path, and no package is named paidia (D148).
      ...["@paidia/core", "@paidia/core/headers", "paidia", "paidia/build"],
      ...["./y.test.ts", "../core/kernel-fake.ts", "../core/features/node-rig.ts"],
      'export * from "../kernel/x.ts";',
      'export type { T } from "../kernel/x.ts";',
      'void import("../kernel/x.ts");',
      'void import("./y.test.ts");',
      'export type U = typeof import("../kernel/x.ts");',
      'export const x = require("../kernel/x.ts");',
    ],
  },
  // The Astro integration: the core through its exports alone (D148), its tests through paths.
  "packages/astro/X.astro": {
    passes: [
      "@paidia/core/fences",
      "@paidia/core/remark",
      "@paidia/core/static",
      "virtual:paidia",
      "./satteri.ts",
    ],
    refused: [
      ...["../kernel/index.ts", "../kernel/x.ts", "./../kernel/x.ts", "../markdown/remark.ts"],
      ...["paidia/astro", "@paidia/protocol", "@paidia/solid", "solid-js"],
    ],
  },
  "packages/astro/x.ts": {
    passes: ["@paidia/core/build", "@paidia/core/headers", "./satteri.ts", "node:http"],
    refused: ["../build/verify.ts", "../protocol/schema.ts", "paidia", "@paidia/react", "react"],
  },
  "packages/astro/x.test.ts": { passes: ["../build/verify.ts", "./index.ts"], refused: [] },
  // Outside packages/: the npm packages by their names, none named paidia (D148).
  "tests/x.ts": {
    passes: ["@paidia/core/testing", "@paidia/core/element"],
    refused: ["paidia", "paidia/testing"],
  },
  "tests/consumers/vite/x.ts": {
    passes: ["@paidia/react", "@paidia/core/element/define", "react"],
    refused: ["paidia/react", "paidia/element/define"],
  },
  "packages/conformance/x.ts": {
    passes: ["../kernel/node.ts", "../kernel/index.ts"],
    refused: ["../kernel/x.ts", "./../kernel/node.ts"],
  },
  // The one switch file that takes types from the kernel.
  "packages/sandbox/switch.ts": {
    passes: ["../kernel/admit.ts", "../protocol/x.ts"],
    refused: ["../kernel/x.ts", "../kernel/index.ts", "../core/x.ts"],
  },
  "packages/sandbox/network/x.ts": {
    passes: ["../frame/policy.ts"],
    refused: ["../../frame/x.ts", "../../kernel/admit.ts"],
  },
  "packages/frame/wire/x.ts": {
    passes: ["../../sandbox/frame/policy.ts", "../../sandbox/network/policy.ts"],
    refused: ["../../sandbox/network/page.ts"],
  },
  // The files that load a module whose address they are given, with every other rule.
  "packages/element/loader-core.ts": {
    passes: ["void import(name);"],
    refused: [
      ...["../kernel/x.ts", "./../kernel/x.ts", "./y.test.ts"],
      "void import(`../kernel/x.ts`);",
    ],
  },
  // Tests and the test helpers of core.
  "packages/core/x.test.ts": {
    passes: ["../kernel/x.ts", "../view/x.ts", "./lsp-fake.ts", "./y.test.ts"],
    refused: ["react", "void import(name);"],
  },
  "packages/core/features/node-rig.ts": { passes: ["../../build/x.ts"], refused: ["vue"] },
  // The Node side's raw JSON-RPC driver: kernel/node.ts (in the loop below) and tests alone import it.
  "packages/kernel/x.test.ts": { passes: ["./rpc.ts"], refused: [] },
  // The model's record holds the kernel's connection (D137): outside core/model, its public
  // modules alone; a feature also reaches the core's port, and the cells how old a text is.
  "packages/core/features/x.ts": {
    passes: [
      ...["../model/feature.ts", "../model/events.ts", "../model/types.ts", "../model/model.ts"],
      ...["../model/core-port.ts", "./y.ts"],
    ],
    refused: [
      // Only the cells read how old a model's text is; `trackSince` writes what admission reads.
      "../model/source.ts",
      ...["../model/hosts.ts", "../model/parts.ts", "../model/session.ts", "../model/state.ts"],
      ...["../model/document.ts", "../model/outputs.ts", "../model/editor-attach.ts"],
      ...[
        "./../model/hosts.ts",
        "../model/feature.ts/../hosts.ts",
        "../controls/../model/parts.ts",
      ],
    ],
  },
  "packages/core/features/cells.ts": {
    passes: ["../model/source.ts", "../model/core-port.ts"],
    refused: ["../model/hosts.ts", "../model/parts.ts"],
  },
  "packages/core/controls/x.ts": {
    passes: ["../model/model.ts", "../model/types.ts", "../features/table.ts"],
    refused: ["../model/core-port.ts", "../model/source.ts", "../model/hosts.ts"],
  },
  "packages/core/model/x.ts": {
    passes: ["./hosts.ts", "./session.ts", "./core-port.ts", "../features/table.ts"],
    refused: ["../../view/x.ts"],
  },
  "packages/element/y.ts": {
    passes: ["../core/model/types.ts", "../core/model/model.ts", "../core/facade.ts"],
    refused: [
      "../core/model/hosts.ts",
      "../core/model/core-port.ts",
      "../core/x/../model/state.ts",
    ],
  },
  "packages/build/y.ts": {
    passes: ["../core/model/feature.ts"],
    refused: ["../core/model/parts.ts", "../core/model/session.ts"],
  },
  // Directories that bear the name of build output, which Biome skips at the root alone.
  "packages/core/result/y.ts": { passes: [], refused: ["../../kernel/x.ts"] },
  "packages/core/dist-x/y.ts": { passes: [], refused: ["../../kernel/x.ts"] },
  "packages/core/generated/y.ts": { passes: [], refused: ["../../kernel/x.ts"] },
  "result-x/y.ts": { passes: ["react"], refused: [] },
};

for (const [layer, may] of Object.entries(LAYERS)) {
  // A file of the layer, and one a level down, which needs no rule of its own. The kernel's
  // node.ts has an override of its own in biome.json: the kernel's rules, and the raw driver.
  const variants: (readonly [string, string])[] = [
    [`packages/${layer}/x.ts`, "../"],
    [`packages/${layer}/sub/x.ts`, "../../"],
  ];
  if (layer === "kernel") variants.push(["packages/kernel/node.ts", "../"]);
  for (const [file, up] of variants) {
    const driver = file.endsWith("/node.ts");
    const passes = ["./y.ts", "./sub/y.ts", ...may.map((name) => `${up}${name}/x.ts`)];
    if (driver) passes.push("./rpc.ts");
    if (up !== "../") passes.push("../y.ts", "../other/y.ts");
    if (ENTRY.includes(layer)) passes.push(`${up}kernel/index.ts`);
    files[file] = {
      passes,
      refused: [
        ...packages.filter((name) => !may.includes(name)).map((name) => `${up}${name}/x.ts`),
        ...["./y.test.ts", `${up}core/lsp-fake.ts`, ...computed],
        `${up}../package.json`,
        "svelte",
        "solid-js",
        "@angular/core",
        ...(layer === "kernel"
          ? ["@codemirror/view", ...(driver ? [] : [up === "../" ? "./rpc.ts" : "../rpc.ts"])]
          : []),
        // Inside the core, a file of it by its path; no package is named paidia (D148).
        ...["@paidia/core", "@paidia/core/data", "paidia/data"],
        ...crooked(up).map((path) =>
          // From the kernel the wall is the other way round.
          layer === "kernel" ? path.replaceAll("core", "data").replaceAll("kernel", "core") : path,
        ),
      ],
    };
  }
}

const own: Record<string, string[]> = {
  react: ["react", "react-dom/client"],
  preact: ["preact"],
  vue: ["vue"],
  svelte: ["svelte/store"],
  solid: ["solid-js", "@solidjs/web"],
  angular: ["@angular/core", "rxjs"],
};
for (const [name, framework] of Object.entries(own)) {
  files[`packages/adapters/${name}/x.ts`] = {
    passes: [
      ...["./generated/x.ts", "./y.ts", "@paidia/core/element"],
      ...["@paidia/core/element/define", "@paidia/core/loader", ...framework],
    ],
    refused: [
      ...["../../element/playground.ts", "../../kernel/index.ts", "../gen/x.ts"],
      ...["../../element/generated/elements.ts", "../../element/generated/../playground.ts"],
      "./generated/../../../kernel/x.ts",
      "./../../kernel/x.ts",
      name === "preact" ? "./../react/index.ts" : "./../preact/index.ts",
      ...["paidia", "paidia/element", "@paidia/core", "@paidia/core/build"],
      ...["@paidia/core/element/../../dist/kernel/x.js", "@paidia/protocol", "@codemirror/view"],
      ...Object.entries(own).flatMap(([other, names]) => (other === name ? [] : names)),
    ],
  };
}

// What `gen/` copies into each wrapper: it names no framework (D219).
files["packages/adapters/shared/x.ts"] = {
  passes: ["./y.ts", "@paidia/core/element", "@paidia/core/element/define"],
  refused: [
    "../react/hooks.ts",
    "../../element/playground.ts",
    "@paidia/core",
    ...Object.values(own).flat(),
  ],
};

const line = (row: string) => (row.includes(" ") ? row : `import ${JSON.stringify(row)};`);

/** The rows of each file on which Biome reports an error. */
const refused = new Map<string, Set<string>>();

beforeAll(() => {
  if (skipped) return;
  const texts = Object.entries(files).map(([file, { passes, refused: no }]) => {
    const code = [...passes, ...no].map(line);
    const text = file.endsWith(".astro") ? ["---", ...code, "---"] : ["", ...code];
    return [file, `${text.join("\n")}\n`] as const;
  });
  for (const { path, line: at } of lint(Object.fromEntries(texts))) {
    const { passes = [], refused: no = [] } = files[path] ?? {};
    const rows = refused.get(path) ?? new Set();
    refused.set(path, rows.add([...passes, ...no][at - 2] ?? `line ${at}`));
  }
});

describe.skipIf(skipped)(`what an import of packages/ may name${skipped}`, () => {
  test.each(Object.entries(files))("%s", (file, { passes, refused: no }) => {
    const found = refused.get(file) ?? new Set<string>();
    expect(passes.filter((row) => found.has(row))).toEqual([]);
    expect(no.filter((row) => !found.has(row))).toEqual([]);
    // Nothing but the rows: the file is read, and its other lines are sound.
    expect(found.size).toBe(no.length);
  });

  test("no comment in packages/ turns these rules off outside tests", () => {
    const off = readdirSync(join(root, "packages"), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.([cm]?[jt]sx?|astro|svelte|vue|html)$/.test(file))
      .filter((file) => !/(^|\/)node_modules\/|\.test\.ts$/.test(file))
      .flatMap((file) => {
        const text = readFileSync(join(root, "packages", file), "utf8");
        // What a comment names before its reason: one rule, a group (`lint/style`) or all of `lint`.
        return [...text.matchAll(/biome-ignore(?:-all|-start)?\s([^:\n]*)/g)]
          .flatMap(([, names = ""]) => names.trim().split(/\s+/))
          .filter((name) =>
            /^lint(\/plugin.*|\/style(\/(noRestrictedImports|noCommonJs))?)?$/.test(name),
          )
          .map((name) => `${file}: ${name}`);
      });
    expect(off).toEqual([]);
  });
});
