/**
 * Which modules of the elements share a file (docs/plan.md D135, D157).
 *
 * The bundler puts together the modules that the same files import. It does not know that a
 * feature's chunk loads after the playground: it makes a file of its own for what the two share,
 * and the first playground fetches many small files, some of them found one parse later. The
 * table of modules knows, by `needs`. So `build.ts` runs the bundler twice: the first answer says
 * what each row loads, and in the second the modules that the same rows load are one file. No
 * row loads a module that it, or what it needs, does not use, but for a small group's: a group
 * under `SMALL` goes into a group that every one of its rows loads anyway, so they fetch one file
 * less and the other rows of that group take a few hundred bytes more, never another file.
 */
import { chunkName, closure, type Graph, isEntry, needsOf } from "./chunks.ts";
import type { ModuleSpec, Phase } from "./modules.ts";

/**
 * The size under which a group joins a larger one: its modules' code as the bundler rendered it,
 * before minifying (a guard, a row of the chunk table and a request cost about this much).
 */
export const SMALL = 1000;

/** The phases, the first first (`Phase`). */
const PHASES: readonly Phase[] = ["parse", "near", "mount", "edit", "active", "item", "use"];

/** The modules that the same rows load, and the files of the first answer they came from. */
interface Group {
  readonly rows: readonly string[];
  readonly files: string[];
  readonly modules: string[];
  size: number;
}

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
  // What each row loads itself, in its own phase: its file and what that imports statically.
  const own = new Map<string, Set<string>>();
  for (const name of Object.keys(modules)) {
    const file = modules[name] && fileOf(modules[name]);
    own.set(name, file === undefined ? new Set() : closure(file, graph));
  }
  for (const name of Object.keys(modules)) {
    const loaded = new Set<string>();
    for (const row of [name, ...needsOf(name, modules)]) {
      const file = modules[row] && fileOf(modules[row]);
      if (file !== undefined) closure(file, graph, loaded);
    }
    for (const file of loaded) loadedBy.set(file, [...(loadedBy.get(file) ?? []), name]);
  }
  const named = new Set(Object.values(modules).flatMap(({ file }) => file ?? []));
  const groups = new Map<string, Group>();
  for (const [file, rows] of loadedBy) {
    if (rows.length < 2 || named.has(file)) continue;
    const name = rows.join(" ");
    const group = groups.get(name) ?? { rows, files: [], modules: [], size: 0 };
    group.files.push(file);
    for (const module of graph[file]?.modules ?? []) {
      group.modules.push(module);
      group.size += graph[file]?.sizes?.[module] ?? Number.POSITIVE_INFINITY;
    }
    groups.set(name, group);
  }
  /** The first phase in which `row` loads one of `files`: its own, or that of a row it needs. */
  const phaseIn = (row: string, files: readonly string[]): number =>
    Math.min(
      ...[row, ...needsOf(row, modules)]
        .filter((by) => files.some((file) => own.get(by)?.has(file)))
        .map((by) => PHASES.indexOf(modules[by]?.loads ?? "parse")),
      PHASES.length,
    );
  mergeSmall(groups, (file) => loadedBy.get(file) ?? [], graph, modules, phaseIn);
  return new Map(
    [...groups].flatMap(([name, { modules }]) => modules.map((m): [string, string] => [m, name])),
  );
}

/**
 * Each group under `SMALL` joins, smallest first, the group with the fewest rows among those that
 * every row of it loads, whose rows load every file it imports, which none of its rows loads in an
 * earlier phase than it (`phaseIn`: a page's script loads what it needs later), and whose other
 * rows load no earlier than its own (a page's script aside), until none is left that can. So no
 * row fetches a file it did not, and no code loads in an earlier phase: a group never joins one
 * that a page's script loads unless that script loads it already. A group that only rows a security setting
 * gates load (switches' page sides, D119) stays apart: what they share goes into no file that
 * the default loads.
 */
function mergeSmall(
  groups: Map<string, Group>,
  loadersOf: (file: string) => readonly string[],
  graph: Graph,
  modules: Readonly<Record<string, ModuleSpec>>,
  phaseIn: (row: string, files: readonly string[]) => number,
): void {
  const gated = (row: string): boolean => {
    const entry = modules[row]?.entry;
    return entry !== undefined && chunkName(entry).startsWith("sandbox-");
  };
  const within = (rows: readonly string[], of: readonly string[]) =>
    rows.every((row) => of.includes(row));
  const phase = (row: string) => PHASES.indexOf(modules[row]?.loads ?? "parse");
  /** When a group's code loads at the earliest beside a page's own script (a row with a `file`). */
  const lazy = (rows: readonly string[]) =>
    Math.min(...rows.filter((row) => modules[row]?.file === undefined).map(phase), PHASES.length);
  const target = (name: string, group: Group): Group | undefined => {
    const imported = group.files
      .flatMap((file) => graph[file]?.imports ?? [])
      .filter((file) => !group.files.includes(file));
    return [...groups]
      .filter(
        ([other, into]) =>
          other !== name &&
          within(group.rows, into.rows) &&
          group.rows.every((row) => phaseIn(row, into.files) >= phaseIn(row, group.files)) &&
          into.rows.every((row) => group.rows.includes(row) || phase(row) >= lazy(group.rows)) &&
          imported.every((file) => within(into.rows, loadersOf(file))),
      )
      .sort(([a, x], [b, y]) => x.rows.length - y.rows.length || a.localeCompare(b))[0]?.[1];
  };
  for (;;) {
    const merge = [...groups]
      .filter(([, group]) => group.size < SMALL && !group.rows.every(gated))
      .sort(([a, x], [b, y]) => x.size - y.size || a.localeCompare(b))
      .flatMap(([name, group]) => {
        const into = target(name, group);
        return into ? [{ name, group, into }] : [];
      })[0];
    if (!merge) return;
    merge.into.files.push(...merge.group.files);
    merge.into.modules.push(...merge.group.modules);
    merge.into.size += merge.group.size;
    groups.delete(merge.name);
  }
}
