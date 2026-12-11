/**
 * Which modules of the elements share a file (docs/plan.md D135).
 *
 * The bundler puts together the modules that the same files import. It does not know that a
 * feature's chunk loads after the playground: it makes a file of its own for what the two share,
 * and the first playground fetches many small files, some of them found one parse later. The
 * table of modules knows, by `needs`. So `build.ts` runs the bundler twice: the first answer says
 * what each row loads, and in the second the modules that the same rows load are one file. No
 * row loads a module that it, or what it needs, does not use.
 */
import { closure, type Graph, isEntry, needsOf } from "./chunks.ts";
import type { ModuleSpec } from "./modules.ts";

/**
 * The group of each module that several rows load: a name for the set of those rows. A row loads
 * the file that holds its entry, what that imports statically, and what its `needs` load. A
 * module in a file with a name of its own (`define.js`) or that one row loads has no group.
 */
export function groupsOf(
  graph: Graph,
  modules: Readonly<Record<string, ModuleSpec>>,
): ReadonlyMap<string, string> {
  const fileOf = ({ entry, file }: ModuleSpec): string | undefined =>
    file ?? Object.keys(graph).find((name) => graph[name]?.modules.some((m) => isEntry(m, entry)));
  const loadedBy = new Map<string, string[]>();
  for (const name of Object.keys(modules)) {
    const loaded = new Set<string>();
    for (const row of [name, ...needsOf(name, modules)]) {
      const file = modules[row] && fileOf(modules[row]);
      if (file !== undefined) closure(file, graph, loaded);
    }
    for (const file of loaded) loadedBy.set(file, [...(loadedBy.get(file) ?? []), name]);
  }
  for (const { file } of Object.values(modules)) if (file !== undefined) loadedBy.delete(file);
  return new Map(
    [...loadedBy].flatMap(([file, rows]) =>
      rows.length > 1
        ? (graph[file]?.modules ?? []).map((module): [string, string] => [module, rows.join(" ")])
        : [],
    ),
  );
}
