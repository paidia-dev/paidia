/**
 * What a directory of cells and exercises holds (docs/plan.md D60): which files are cells, and which
 * directories exercises. How they are read is in `exercises.ts`.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";

/** What `<dir>` holds: cells (files) and exercises (directories), by path under `<dir>`. */
export interface Found {
  cells: string[];
  exercises: { path: string; files: Record<string, string | undefined> }[];
}

export const ROLES = ["setup", "prelude", "template", "solution", "tests"] as const;
export type Role = (typeof ROLES)[number];

/** The role a file name plays in an exercise, if any: `template.ml` is `template`. */
function roleOf(name: string, extensions: string[]): Role | undefined {
  const ext = extensions.find((e) => name.endsWith(e));
  if (ext === undefined) return undefined;
  return ROLES.find((r) => r === name.slice(0, -ext.length));
}

/** The cells and exercises under `dir`, each sorted by path. */
export async function discover(dir: string, extensions: string[]): Promise<Found> {
  const found: Found = { cells: [], exercises: [] };
  const walk = async (path: string): Promise<void> => {
    const entries = await readdir(join(dir, path), { withFileTypes: true });
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    const roles: Record<string, string | undefined> = {};
    for (const name of files) {
      const role = roleOf(name, extensions);
      if (role && ["template", "solution", "tests"].includes(role)) roles[role] = name;
    }
    if (Object.keys(roles).length > 0) {
      for (const name of files) {
        const role = roleOf(name, extensions);
        if (role) roles[role] = name;
      }
      found.exercises.push({ path: path || ".", files: roles });
      return; // everything inside an exercise belongs to it
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const sub = path ? join(path, entry.name) : entry.name;
      if (entry.isDirectory()) await walk(sub);
      else if (entry.isFile() && extensions.some((e) => entry.name.endsWith(e)))
        found.cells.push(sub);
    }
  };
  await walk("");
  return found;
}
