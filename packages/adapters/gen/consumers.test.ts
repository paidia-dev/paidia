// Each export of a framework package that runs, used by a page built from the packed packages
// (docs/plan.md D154).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FRAMEWORKS, surface } from "./baseline.ts";

const root = join(import.meta.dirname, "..", "..", "..");

describe("the consumer pages (tests/consumers)", () => {
  // A doc or decision promises each export: a page of the consumers, built from the packed
  // packages (`tests/consumers`), imports each from the subpath that exports it. A type-only name
  // (an interface or a type) is held by the baseline and by the pages' type checks instead.
  test.each(FRAMEWORKS)("every export of @paidia/%s that runs is used by a consumer page", (f) => {
    const imported = consumerImports();
    const missing = [...surface(f).names]
      .filter(([, declaration]) => !/^(interface|type) /.test(declaration))
      .map(([key]) => key.split(" ") as [string, string])
      .filter(([subpath, name]) => {
        const from = subpath === "." ? `@paidia/${f}` : `@paidia/${f}/${subpath.slice(2)}`;
        return !imported.get(from)?.has(name);
      });
    expect(missing).toEqual([]);
  });
});

/** Each name the consumer pages import, by the module it comes from. */
function consumerImports(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const sources = ["tests/consumers/vite/src", "tests/consumers/angular/src"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(ts|vue|svelte)$/.test(file))
      .map((file) => readFileSync(join(root, dir, file), "utf8")),
  );
  for (const source of sources)
    for (const [, list = "", from = ""] of source.matchAll(
      /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g,
    )) {
      const names = found.get(from) ?? new Set<string>();
      for (const entry of list.split(","))
        names.add(
          entry
            .trim()
            .replace(/^type\s+/, "")
            .replace(/\s+as\s+\w+$/, ""),
        );
      found.set(from, names);
    }
  return found;
}
