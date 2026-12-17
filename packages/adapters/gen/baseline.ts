// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The framework packages' API baselines (`packages/build/api-golden/<name>.txt`, D102) as the
 * tests read them: each package's subpaths, and its names with their declarations (D154).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..", "..");

/** The six framework packages, each by the name of its API baseline (`packages/build/api-golden`). */
export const FRAMEWORKS = ["react", "preact", "vue", "svelte", "solid", "angular"] as const;
export type Framework = (typeof FRAMEWORKS)[number];

/**
 * A package's subpaths, its names with their declarations, and the members of those that have
 * them (`<subpath> <Name>.<member>`), from its API baseline.
 */
export function surface(framework: Framework): {
  subpaths: string[];
  names: Map<string, string>;
  members: Map<string, string>;
} {
  const text = readFileSync(join(root, "packages/build/api-golden", `${framework}.txt`), "utf8");
  const subpaths: string[] = [];
  const names = new Map<string, string>();
  const members = new Map<string, string>();
  for (const line of text.split("\n")) {
    const [key = "", declaration = ""] = line.split("\t");
    const [kind, subpath = "", name = ""] = key.split(" ");
    if (kind === "export") subpaths.push(subpath);
    // A member (`Name.member`) is not a name.
    if (kind === "name")
      (name.includes(".") ? members : names).set(`${subpath} ${name}`, declaration);
  }
  return { subpaths, names, members };
}
