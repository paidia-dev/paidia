import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { diff, packageSurfaces, parse, render, report, type Surface } from "./api-surface.ts";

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

  it("reads back what it writes", () => {
    const s = surfaceWith("export type A = { a: 1 };\n").get("protocol.txt") ?? new Map();
    expect(parse(render(s))).toEqual(s);
  });
});
