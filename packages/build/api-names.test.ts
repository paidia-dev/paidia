/**
 * What the public names of the npm packages keep to (D159), read from the baselines of
 * `api-surface.ts`: no type is named like one of the browser's, inside a package a name is one
 * type, and a number of time carries its unit.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { readGolden } from "./api-surface.ts";

/** Whoever writes a language server looks for LSP's own name; `vscode-languageserver-types` has it too. */
const LSPS = ["protocol.txt: Range"];

/** The wrappers that spell a prop as the attribute's name in camel case (D127); React's and Preact's is the property. */
const ATTRIBUTE_PROPS = ["solid.txt", "vue.txt", "svelte.txt", "angular.txt"];
const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** What Playwright's own page takes, and a count: the sessions that wait for a jail. */
const OTHERS = /^(BrowserPage\..*|RemoteStatus\.waiting)$/;

const TYPE = /^(export )?(declare )?(abstract )?(interface|type|class|enum) /;

/** The types of TypeScript's DOM library. */
function platform(): Set<string> {
  const lib = dirname(ts.getDefaultLibFilePath({}));
  const found = new Set<string>();
  for (const file of readdirSync(lib).filter((name) => /^lib\.(dom|webworker)\b/.test(name)))
    for (const s of ts.createSourceFile(
      file,
      readFileSync(join(lib, file), "utf8"),
      ts.ScriptTarget.Latest,
    ).statements)
      if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) found.add(s.name.text);
  return found;
}

/** Each public type, as `<package>: <name>`, with the texts of its declarations that differ. */
function types(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const [file, surface] of readGolden()) {
    const byPath = new Map<string, string[]>();
    for (const [key, value] of surface) {
      const [, path, name, member = ""] = /^name (\S+) ([^.]+)(\..+)?$/.exec(key) ?? [];
      if (!path || !name || (!member && !TYPE.test(value))) continue;
      const at = `${file}: ${name}\n${path}`;
      if (!member) byPath.set(at, [value]);
      else byPath.get(at)?.push(`${member} ${value}`);
    }
    for (const [at, lines] of byPath) {
      const name = at.slice(0, at.indexOf("\n"));
      found.set(name, (found.get(name) ?? new Set()).add(lines.sort().join("\n")));
    }
  }
  return found;
}

describe("the public names of the npm packages (D159)", () => {
  const all = types();

  it("no type is named like one of the browser's", () => {
    const dom = platform();
    expect(dom.has("Storage") && dom.has("Range") && all.size > 200).toBe(true);
    const same = [...all.keys()].filter((at) => dom.has(at.slice(at.indexOf(": ") + 2)));
    expect(same).toEqual(LSPS);
  });

  it("inside a package a name is one type", () => {
    expect([...all].filter(([, shapes]) => shapes.size > 1).map(([at]) => at)).toEqual([]);
  });

  it("a number of time says its unit in its name", () => {
    const bare: string[] = [];
    const golden = readGolden();
    // An attribute (`run-timeout`) is short, and so is the prop that is its name (`runTimeout`).
    const attributes = new Set<string>();
    for (const key of golden.get("core-data.txt")?.keys() ?? []) {
      const [, attribute] = /^element \S+ attribute (\S+)$/.exec(key) ?? [];
      if (attribute) attributes.add(camel(attribute));
    }
    expect(attributes.has("runTimeout")).toBe(true);
    for (const [file, surface] of golden)
      for (const [key, value] of surface) {
        const name = key.slice(key.lastIndexOf(" ") + 1);
        if (file === "core-data.txt" || name.includes("-")) continue;
        if (ATTRIBUTE_PROPS.includes(file) && attributes.has(name.slice(name.lastIndexOf(".") + 1)))
          continue;
        if (OTHERS.test(name)) continue;
        for (const [, said = ""] of value.matchAll(/([\w$]+)\??: (?:undefined \| )?number\b/g))
          if (/timeout|delay|wait/i.test(said) && !/(Ms|Seconds)$/.test(said))
            bare.push(`${file}: ${name} (${said})`);
      }
    expect(bare).toEqual([]);
  });
});
