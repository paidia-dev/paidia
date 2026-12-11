/**
 * Each file that a page or an `import()` enters names every file it loads (docs/plan.md D135).
 *
 * A browser finds the static imports of a file when it has read it. `controls.js` imports a file
 * that imports the settings' file: a page would ask for the settings only once the other has come, a
 * round trip later. So `build.ts` adds to a file that is entered an import of each file it loads
 * deeper, and the browser asks for all of them at once. The modules run in the same order: the added
 * imports come last.
 */
import { closure, type Graph, isEntry, needsOf } from "./chunks.ts";
import type { ModuleSpec } from "./modules.ts";

/** The script every page with an element loads first. */
const FIRST = "define.js";

/**
 * The files that `file` loads and does not name, if a row of `modules` enters it. Those that the
 * page has by then are left out: what `define.js` loads, and the chunks of the row's `needs` that an
 * `import()` enters. A need with another `file` is there for a page or an export to name.
 */
export function unnamed(
  file: string,
  graph: Graph,
  modules: Readonly<Record<string, ModuleSpec>>,
): string[] {
  const enters = (name: string, { entry }: ModuleSpec) =>
    graph[name]?.entries.some((module) => isEntry(module, entry)) ?? false;
  const found = Object.keys(modules).flatMap((row) => {
    if (!enters(file, modules[row] as ModuleSpec)) return [];
    const known = new Set([file, ...(graph[file]?.imports ?? [])]);
    for (const need of needsOf(row, modules)) {
      const spec = modules[need] as ModuleSpec;
      const own = Object.keys(graph).find((name) => enters(name, spec));
      if (own !== undefined && (spec.file ?? FIRST) === FIRST)
        for (const name of closure(own, graph)) known.add(name);
    }
    return [...closure(file, graph)].filter((name) => !known.has(name));
  });
  return [...new Set(found)];
}
