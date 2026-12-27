import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SWITCHES } from "./index.ts";
import { validateAutorun } from "./autorun/validate.ts";
import { validateCanvas } from "./canvas/validate.ts";
import { validateMarkup } from "./markup/validate.ts";
import { validateNetwork } from "./network/validate.ts";
import { validateRenderers } from "./renderers/validate.ts";
import { validateThreads } from "./threads/validate.ts";
import { FRAME_TOOLS, TOOLS } from "./node.ts";
import { RULES } from "./rules.ts";

const packages = join(import.meta.dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
const STATIC =
  /(?:^|\n)\s*(?:import|export)\b[^;'"]*?\bfrom\s*["'](\.[^"']+)["']|(?:^|\n)\s*import\s*["'](\.[^"']+)["']/g;

/** The files a module reaches through static imports (never `import()`), with itself. */
function staticGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(STATIC)) {
      const target = resolve(dirname(file), (m[1] ?? m[2]) as string);
      if (/\.tsx?$/.test(target)) visit(target);
    }
  };
  visit(entry);
  return seen;
}

describe("the switches as directories (D119)", () => {
  it("are the directories that hold a page side, each with its parts; the default is not one", () => {
    const here = import.meta.dirname;
    const holds = (id: string, name: string) => existsSync(join(here, id, name));
    const directories = readdirSync(here).filter((id) => holds(id, "page.ts"));
    expect(SWITCHES.map((s) => s.rules.id).sort()).toEqual(directories.sort());
    for (const id of directories)
      for (const name of ["validate.ts", "build.ts", "expected.json"])
        expect(holds(id, name), `${id}/${name}`).toBe(true);
    expect(holds("frame", "expected.json")).toBe(true);
    // Six switches, and nothing adds one (.claude/rules/switches.md). The three lists are of the same.
    expect(RULES.map((s) => s.id)).toEqual([
      "network",
      "renderers",
      "autorun",
      "markup",
      "threads",
      "canvas",
    ]);
    for (const list of [SWITCHES, TOOLS]) {
      expect(list).toHaveLength(RULES.length);
      for (const [i, { rules }] of list.entries()) expect(rules).toBe(RULES[i]);
    }
  });

  it("are frozen, the lists and every object in them: a built page's chunks export them", () => {
    const thawed = (value: unknown, at: string): string[] =>
      typeof value !== "object" || value === null
        ? []
        : [
            ...(Object.isFrozen(value) ? [] : [at]),
            ...Object.entries(value).flatMap(([key, held]) => thawed(held, `${at}.${key}`)),
          ];
    expect(thawed({ RULES, SWITCHES, TOOLS, FRAME_TOOLS }, "")).toEqual([""]);
  });

  it("is imported only by the kernel, the frame, the build tools, the headers and the tests", () => {
    const allowed = /^(kernel|frame|build|headers|sandbox|conformance|testing|markdown|astro)\//;
    const importers = sources(packages).filter(
      (file) =>
        !relative(packages, file).startsWith("sandbox/") &&
        /from\s+["'](\.\.\/)+sandbox\//.test(readFileSync(file, "utf8")),
    );
    expect(importers.length).toBeGreaterThan(0);
    for (const file of importers) expect(relative(packages, file)).toMatch(allowed);
  });

  it("is reached statically from the kernel's entries by the frame's policy and the validators only", () => {
    for (const entry of ["kernel/index.ts", "kernel/node.ts"]) {
      const reached = [...staticGraph(join(packages, entry))]
        .map((file) => relative(packages, file))
        .filter((file) => file.startsWith("sandbox/"))
        .filter((file) => !file.startsWith("sandbox/frame/") && !file.endsWith("/validate.ts"))
        .sort();
      // The lists, one with the lazy imports; the pages and everything else of a switch stay behind them.
      for (const file of reached)
        expect(
          ["index", "rules", "switch"].map((name) => `sandbox/${name}.ts`),
          entry,
        ).toContain(file);
    }
  });

  it("throws at the call, synchronously, with what is wrong", () => {
    expect(() => validateNetwork(["*"])).toThrow(TypeError);
    expect(() => validateRenderers("none")).toThrow(TypeError);
    expect(validateRenderers(["b", "a", "b"])).toEqual(["a", "b"]);
    expect(() => validateAutorun(true)).toThrow(TypeError);
    expect(validateAutorun("off")).toBe("off");
    expect(() => validateMarkup("markdown")).toThrow(TypeError);
    expect(validateMarkup("text")).toBe("text");
    expect(() => validateThreads("on")).toThrow(TypeError);
    expect(validateThreads("off")).toBe("off");
    expect(() => validateCanvas(true)).toThrow(TypeError);
    expect(validateCanvas("on")).toBe("on");
  });
});
