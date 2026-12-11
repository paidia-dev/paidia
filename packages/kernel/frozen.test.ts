import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as protocol from "../protocol/index.ts";
import * as remote from "../protocol/remote.ts";
import "./index.ts";
import { sink } from "./sink.ts";

/** The source of each file of `dir` that is no test, without its comments. */
const sources = (dir: string): string[] =>
  readdirSync(join(import.meta.dirname, dir))
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) =>
      readFileSync(join(import.meta.dirname, dir, file), "utf8").replace(
        /\/\*.*?\*\/|^\s*\/\/.*?$/gms,
        "",
      ),
    );

const words = (text: string): string[] => text.match(/\w+/g) ?? [];

/** The values `source` imports from the protocol, by name. */
const imported = (source: string): string[] =>
  [...source.matchAll(/^import \{([^}]*)\} from "\.\.\/protocol\/[\w-]+\.ts";/gm)].flatMap(
    ([, names = ""]) => words(names.replace(/\btype \w+/g, "")),
  );

/** Each top-level name of `files` with the words of its declaration. */
function declarations(files: string[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const part of files.flatMap((file) => file.split(/^(?=[a-z])/m))) {
    const name = /^(?:export )?(?:async )?(?:const|function|class) (\w+)/.exec(part)?.[1];
    if (name) found.set(name, [...(found.get(name) ?? []), ...words(part)]);
  }
  return found;
}

/** `names`, and every name their declarations use, at any depth. */
function reached(names: string[], all: Map<string, string[]>): Set<string> {
  const found = new Set<string>();
  const visit = (name: string) => {
    if (found.has(name) || !all.has(name)) return;
    found.add(name);
    all.get(name)?.forEach(visit);
  };
  names.forEach(visit);
  return found;
}

/** Whether a script could change `value`, or an object in it. */
const open = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  (!Object.isFrozen(value) || Object.values(value).some(open));

describe("what the kernel checks with (D111)", () => {
  // `frozen.ts` itself is left out: what it names says nothing of what the kernel uses.
  const names = sources(".")
    .filter((source) => !source.includes("function freezeChecks"))
    .flatMap(imported);
  const used = reached(names, declarations(sources("../protocol")));

  it("is frozen once the kernel is loaded: what it imports of the protocol, and all that is made of", () => {
    const exports = Object.entries({ ...protocol, ...remote });
    expect(exports.filter(([name, value]) => used.has(name) && open(value))).toEqual([]);
  });

  it("is found in the sources: what is imported, and the parts of it", () => {
    for (const name of ["manifestSchema", "directoryIndex", "readBefore", "ROLES"])
      expect(names).toContain(name);
    for (const name of ["variant", "PROBES", "POLICIES", "outputDecl", "KINDS", "beforeSchema"])
      expect(used).toContain(name);
    expect(used).toContain("welcomeSchema");
    expect(open(Object.freeze([Object.freeze({ check: {} })]))).toBe(true);
  });

  it("refuses a new check for a manifest or an index", () => {
    for (const schema of [protocol.manifestSchema, protocol.directoryIndex])
      expect(() => Object.assign(schema, { check: () => true })).toThrow(TypeError);
  });
});

describe("the way to the HTML sink (D122)", () => {
  it("cannot be put in another's place", () => {
    expect(() => Object.assign(sink, { load: async () => ({}) })).toThrow(TypeError);
  });
});
