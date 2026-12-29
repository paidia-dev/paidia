/**
 * The licences of a built directory (docs/plan.md D235), only where it holds the elements:
 *
 *   LICENSE-MIT.txt, LICENSE-APACHE.txt   the framework's own two texts
 *   licenses.md                           the notices of the packages the elements bundle
 *   licenses.txt                          the list a site links: the framework and each language package,
 *                                         with its licence and where its texts and sources are
 *
 * The first three are copied from beside the elements (`packages/element/build.ts`).
 */
import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NOTICES, OWN_LICENCES, UTF8_MARK } from "../element/notices.ts";
import type { Manifest } from "../protocol/index.ts";
import { copy } from "./output.ts";

/** A package of the directory, with the files of its own directory there. */
export interface Held {
  manifest: Manifest;
  /** Its directory, from the top of the built one: `packages/<id>.<hash>/`. */
  path: string;
  files: readonly string[];
}

const TEXTS = [...OWN_LICENCES, NOTICES];

/** Copies the framework's licence texts from `element`, the directory that holds the elements. */
export async function copyLicences(element: string, out: string): Promise<void> {
  for (const file of TEXTS) {
    const from = join(element, file);
    if (!(await stat(from).catch(() => undefined)))
      throw new Error(
        `${element}: no ${file} in it: a site that serves the elements owes their licence texts, which the elements' build writes beside element/ and chunks/, as in the npm package's cdn/`,
      );
    await copy(from, join(out, file));
  }
}

/** Every string in a JSON value. */
export const stringsOf = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : value !== null && typeof value === "object"
      ? Object.values(value).flatMap(stringsOf)
      : [];

const directoryOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);

/**
 * The files of a package that no page asks for: its licence texts, notices and sources, whatever their
 * names. `source.json` is what the manifest was made from. Those among the examples are left out: the
 * input and the expected output of one.
 */
export function besideManifest({ manifest, files }: Held): string[] {
  const named = new Set(["manifest.json", "source.json", ...stringsOf(manifest)]);
  const examples = new Set(
    stringsOf(manifest.examples)
      .filter((path) => files.includes(path))
      .map(directoryOf),
  );
  examples.delete("");
  return files.filter((path) => !named.has(path) && !examples.has(directoryOf(path)));
}

/** A package's own words on one line, so that none reads as another entry. */
const line = (text: string): string => text.replace(/\s+/g, " ").trim();

/** What holds the code that a list is of: a playgrounds directory, a pack's folder, one for a bundler, or a page with a pack in it (D251). */
export type Holder = "directory" | "pack" | "module" | "page";

/** How a list for each begins, and where the elements are in it. */
const WORDS: Readonly<Record<Holder, { first: string; elements: string }>> = {
  directory: {
    first: "this directory holds. Each path is relative to this file.",
    elements: "element/ and chunks/",
  },
  pack: { first: "this directory holds. Each path is relative to this file.", elements: "pack.js" },
  module: {
    first: "this directory holds. Each path is relative to this file.",
    elements: "the npm package's elements, which are not here",
  },
  page: {
    first: "this page holds. The files named below follow, each after a line with its path.",
    elements: "its first script",
  },
};

/** The list, as text: a browser shows it as it is. */
export function licenceList(
  packages: readonly Held[],
  version?: string,
  holder: Holder = "directory",
): string {
  const entry = (title: string, license: string, where: string, files: readonly string[]) => [
    "",
    line(title),
    `  License: ${line(license)}`,
    `  Texts and sources${where}:${files.length > 0 ? "" : " none"}`,
    ...files.map((file) => `    ${line(file)}`),
  ];
  return [
    `${UTF8_MARK}Licenses of what ${WORDS[holder].first}`,
    ...entry(`Paidia${version === undefined ? "" : ` ${version}`}`, "MIT OR Apache-2.0", "", [
      ...OWN_LICENCES,
      `${NOTICES} (the packages bundled in ${WORDS[holder].elements})`,
      ...(holder === "page" || holder === "module"
        ? []
        : [
            "element/themes/all.css (its first lines: the colour schemes that the theme presets follow)",
          ]),
      "https://github.com/paidia-dev/paidia",
    ]),
    ...packages.flatMap((held) => {
      const { name, id, version, license } = held.manifest;
      // The directory once: a narrow screen breaks a long path.
      const where = `, in ${held.path}`;
      return entry(`${name} (${id} ${version})`, license, where, besideManifest(held));
    }),
    "",
  ].join("\n");
}

/** Writes `licenses.txt`. */
export const writeLicenceList = (
  out: string,
  packages: readonly Held[],
  version?: string,
): Promise<void> => writeFile(join(out, "licenses.txt"), licenceList(packages, version));
