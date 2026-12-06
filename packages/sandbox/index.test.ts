import { readdirSync, readFileSync, statSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";
import { PAGES } from "./index.ts";
import { validateAutorun } from "./autorun/validate.ts";
import { validateMarkup } from "./markup/validate.ts";
import { validateNetwork } from "./network/validate.ts";
import { validateRenderers } from "./renderers/validate.ts";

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
  it("every switch with a value has its validator and a table, and its page side where the page needs one", () => {
    for (const id of ["autorun", "network", "renderers"] as const) {
      expect(statSync(join(import.meta.dirname, id, "validate.ts")).isFile()).toBe(true);
      expect(statSync(join(import.meta.dirname, id, "page.ts")).isFile()).toBe(true);
    }
    expect(Object.keys(PAGES).sort()).toEqual(["autorun", "network", "renderers"]);
    // `markup` has none: its rule is a few lines of the page's own words, and it loads nothing.
    expect(statSync(join(import.meta.dirname, "markup", "validate.ts")).isFile()).toBe(true);
    expect(statSync(join(import.meta.dirname, "markup", "expected.json")).isFile()).toBe(true);
    expect(statSync(join(import.meta.dirname, "frame", "expected.json")).isFile()).toBe(true);
    expect(statSync(join(import.meta.dirname, "network", "expected.json")).isFile()).toBe(true);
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
      // The registry holds the lazy imports; the pages and everything else of a switch stay behind them.
      for (const file of reached)
        expect(["sandbox/index.ts", "sandbox/switch.ts"], entry).toContain(file);
    }
  });

  it("keeps the validators together under 1.5 kB of brotli", async () => {
    const out = (await build({
      configFile: false,
      logLevel: "silent",
      build: {
        write: false,
        minify: true,
        target: "es2022",
        lib: {
          entry: {
            v: join(import.meta.dirname, "validators-entry.ts"),
          },
          formats: ["es"],
        },
      },
    })) as { output: { code: string }[] }[];
    const code = out[0]?.output[0]?.code ?? "";
    const bytes = brotliCompressSync(code, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length;
    expect(bytes).toBeGreaterThan(300);
    expect(bytes).toBeLessThan(1500);
  });

  it("throws at the call, synchronously, with what is wrong", () => {
    expect(() => validateNetwork(["*"])).toThrow(TypeError);
    expect(() => validateRenderers("none")).toThrow(TypeError);
    expect(validateRenderers(["b", "a", "b"])).toEqual(["a", "b"]);
    expect(() => validateAutorun(true)).toThrow(TypeError);
    expect(validateAutorun("off")).toBe("off");
    expect(() => validateMarkup("markdown")).toThrow(TypeError);
    expect(validateMarkup("text")).toBe("text");
  });
});
