import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OUTSIDE_SEMVER } from "./npm-common.ts";
import {
  diff,
  OUTSIDE,
  packageSurfaces,
  parse,
  readGolden,
  render,
  report,
  type Surface,
} from "./api-surface.ts";

const work = mkdtempSync(join(tmpdir(), "api-surface-test-"));
afterEach(() => rmSync(work, { recursive: true, force: true }));

/**
 * `@paidia/protocol` with one typed subpath and a sheet, from the given declarations, and other
 * files of the package beside them.
 */
function surfaceWith(
  declarations: string,
  files: Record<string, string> = {},
): Map<string, Surface> {
  const dir = join(work, "node_modules", "@paidia", "protocol");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "@paidia/protocol",
      type: "module",
      exports: {
        ".": { types: "./index.d.ts", default: "./index.js" },
        "./sheet.css": "./sheet.css",
        "./internal": { types: "./internal.d.ts", default: "./internal.js" },
      },
    }),
  );
  writeFileSync(join(dir, "index.d.ts"), declarations);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return packageSurfaces(work, new Map([["protocol", dir]]));
}

describe("the API surface", () => {
  it("names each export with its declaration, and the export map", () => {
    const s = surfaceWith(
      "/** doc */ export interface Item { kind: string }\nexport declare function run(code: string): Promise<Item>;\nexport declare const VERSION: 1;\n",
    ).get("protocol.txt");
    expect(s?.get("export .")).toBe('{"types":"./index.d.ts","default":"./index.js"}');
    expect(s?.get("name . Item")).toBe("interface Item { }");
    expect(s?.get("name . Item.kind")).toBe("kind: string;");
    expect(s?.get("name . run")).toBe("function run(code: string): Promise<Item>;");
    expect(s?.get("name . VERSION")).toBe("const VERSION: 1");
    expect(s?.get("name ./sheet.css *")).toBe("no types");
  });

  it("calls a changed or removed name breaking, and an added one not", () => {
    const before = surfaceWith(
      "export interface Item { kind: string }\nexport declare const OLD: 1;\n",
    );
    const after = surfaceWith(
      "export interface Item { kind: number }\nexport declare const NEW: 2;\n",
    );
    const text = report(diff(before, after));
    expect(text).toContain("breaking: changed protocol.txt: name . Item.kind");
    expect(text).toContain("was: kind: string;");
    expect(text).toContain("breaking: removed protocol.txt: name . OLD");
    expect(text).toMatch(/^added protocol\.txt: name \. NEW$/m);
    expect(report(diff(before, before))).toBe("");
  });

  it("holds what the exports' types name but no export gives, wherever its file is", () => {
    const at = (path: string, member: string) =>
      surfaceWith(
        `export declare function configure(options: import("./${path}").Options): void;\n`,
        {
          [`${path}.d.ts`]: `import type { Base } from "./base";\nexport interface Options { base?: Base; ${member} }\n`,
          [`${path.replace(/[^/]+$/, "")}base.d.ts`]: "export type Base = string | URL;\n",
        },
      );
    const before = at("options", "code: string;");
    const s = before.get("protocol.txt");
    expect(s?.get("name . configure")).toBe("function configure(options: Options): void;");
    expect(s?.get("internal Options.base")).toBe("base?: Base;");
    expect(s?.get("internal Base")).toBe("type Base = string | URL;");
    expect(report(diff(before, at("deep/options", "code: string;")))).toBe("");
    const text = report(diff(before, at("options", "code: number;")));
    expect(text).toContain("breaking: changed protocol.txt: internal Options.code");
  });

  it("records a subpath outside the semver guarantee as one line, none of its names (D150)", () => {
    const s = surfaceWith("export interface Item { kind: string }\n", {
      "internal.d.ts":
        "export interface Engine { start(): void; stop(): void }\nexport declare function schema(x: Hidden): Engine;\ninterface Hidden { a: 1 }\nexport {};\n",
    }).get("protocol.txt");
    expect(s?.get("subpath ./internal")).toBe(OUTSIDE);
    // Its export line, and the line that says it is outside the guarantee.
    expect([...(s?.keys() ?? [])].filter((k) => /\.\/internal|Engine|Hidden/.test(k))).toEqual([
      "export ./internal",
      "subpath ./internal",
    ]);
    expect(s?.get("name . Item.kind")).toBe("kind: string;");
  });

  it("records a type computed from a value's type as computed: a move of policy it hides is no change (D159)", () => {
    // `Published` widens `none` and `check` and keeps `run`, as `protocol/methods.ts` does.
    const at = (admits: string) =>
      surfaceWith(
        'import { type Published, ROWS } from "./methods";\nexport declare const METHOD: Published<typeof ROWS>;\n',
        {
          "methods.d.ts": `export type Published<T> = { readonly [N in keyof T]: { readonly [K in keyof T[N]]: K extends "admits" ? (T[N][K] extends "run" ? "run" : "none" | "check") : T[N][K] } };\nexport declare const ROWS: { readonly step: { readonly admits: ${admits}; readonly timeoutMs: number } };\n`,
        },
      );
    const before = at('"none"');
    const s = before.get("protocol.txt");
    expect(s?.get("name . METHOD")).toBe("const METHOD: Published<typeof ROWS>");
    expect(s?.get("name . METHOD.step.admits")).toBe('readonly admits: "check" | "none";');
    expect([...(s?.keys() ?? [])].filter((k) => k.startsWith("internal ROWS"))).toEqual([]);
    expect(report(diff(before, at('"check"')))).toBe("");
    expect(report(diff(before, at('"run"')))).toContain(
      'breaking: changed protocol.txt: name . METHOD.step.admits\n  was: readonly admits: "check" | "none";\n  now: readonly admits: "run";',
    );
  });

  it("reads back what it writes", () => {
    const s = surfaceWith("export type A = { a: 1 };\n").get("protocol.txt") ?? new Map();
    expect(parse(render(s))).toEqual(s);
  });
});

describe("the baseline of the packages' surface (D150)", () => {
  const golden = readGolden();
  const lines = (file: string) => [...(golden.get(file)?.keys() ?? [])];

  it("has the Markdown plugin's options and nothing else of the remark subpath", () => {
    const names = new Set(
      lines("core.txt")
        .filter((k) => k.startsWith("name ./remark "))
        .map((k) => k.split(" ")[2]?.split(".")[0]),
    );
    expect([...names].sort()).toEqual([
      "FenceDefaults",
      "FenceTabs",
      "MarkdownOptions",
      "default",
      "remarkPlaygrounds",
    ]);
  });

  it("gives every type of the worker's entry", () => {
    expect(lines("worker.txt").filter((k) => k.startsWith("internal "))).toEqual([]);
  });

  it("holds no implementation column of the attribute table", () => {
    for (const file of ["data.txt", "core-data.txt"])
      expect(lines(file).filter((k) => /ATTRIBUTES\S*\.(live|property|option)$/.test(k))).toEqual(
        [],
      );
  });

  it("exports the kernel's engine, router, client and launcher under no subpath of the guarantee (D155)", () => {
    for (const [file, surface] of golden)
      expect(
        [...surface.keys()].filter((k) =>
          /^name \S+ (Engine|Router|Client|Launcher|Launched)(\.|$)/.test(k),
        ),
        file,
      ).toEqual([]);
  });

  it("holds each subpath outside the semver guarantee as one line, none of its names", () => {
    for (const { id, subpath } of OUTSIDE_SEMVER) {
      const file = lines(`${id}.txt`);
      expect(file, `${id} ${subpath}`).toContain(`subpath ${subpath}`);
      expect(file.filter((k) => k.startsWith(`name ${subpath} `))).toEqual([]);
    }
  });

  it("holds no limit as a literal type", () => {
    for (const [file, surface] of golden)
      for (const [key, line] of surface)
        if (!file.startsWith("core-data") && /^(name|internal) .*(LIMITS|_MAX|MAX_)/.test(key))
          expect(line, `${file}: ${key}`).not.toMatch(/: \d+;$|= \d+$/);
  });

  it("types METHOD's limits, and a request's admission short of a run, as their kinds, not their values (D159)", () => {
    let published = 0;
    for (const [file, surface] of golden)
      for (const [key, line] of surface) {
        if (/^(name \S+|internal) METHOD\.\w+\.limits\.\w+$/.test(key))
          expect(line, `${file}: ${key}`).toMatch(/: number;$/);
        // Where METHOD is published, it is the table typed by `Published`, declared once.
        if (/^name \S+ METHOD$/.test(key)) {
          published += 1;
          expect(line, `${file}: ${key}`).toBe("const METHOD: Published<typeof ROWS>");
        }
      }
    expect(published).toBe(2);
    const widened = golden.get("protocol.txt")?.get("name . Published") ?? "";
    expect(widened).toContain(`T[N][K] extends "run" ? "run"`);
    expect(widened).toContain(`: "none" | "check"`);
  });

  it("names, in the core's root, ./conformance and ./exercises, no type that only an internal line gives (D159)", () => {
    // A type some package declares but none of its exports gives; a value's `typeof` is not one.
    const internal = new Set<string>();
    for (const surface of golden.values())
      for (const [key, line] of surface)
        if (/^internal \w+$/.test(key) && !/^(const|function) /.test(line))
          internal.add(key.slice("internal ".length));
    const core = golden.get("core.txt") ?? new Map<string, string>();
    const named = new Set([...core.keys()].map((k) => /^name \S+ (\w+)/.exec(k)?.[1]));
    const unnamed: string[] = [];
    for (const [key, line] of core) {
      const [kind, subpath, name] = key.split(" ");
      if (kind !== "name" || ![".", "./conformance", "./exercises"].includes(subpath ?? ""))
        continue;
      for (const word of new Set(line.match(/\b[A-Za-z_]\w*\b/g)))
        if (internal.has(word) && !named.has(word)) unnamed.push(`${subpath} ${name}: ${word}`);
    }
    expect(unnamed).toEqual([]);
  });
});
