// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The notices of the third-party code that built scripts bundle (docs/plan.md D150): each npm
 * package that a file holds, with its licence text and the files that hold it. The bundler lists the
 * packages (`build.license` of Vite); the elements' graph says which file holds which. The decoder of brotli, which
 * is built from brotli's own sources and is no npm package, is listed here (`brotliLicence`). `licenses.md` is
 * the file a reader opens; `licenses.json` is the same as data, for the package's `REUSE.toml` and the
 * checks. The two go beside the directories of the scripts, never in them (the chunk table pins every
 * file there): `cdn/` has them for `cdn/element/` and `cdn/chunks/`, and `dist/` for `dist/build/`, which
 * holds the parser of pages (`packages/build/npm-dist.ts`). Beside the elements, the framework's own two
 * texts go with them (`OWN_LICENCES`, D235).
 */
import { readFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import type { Graph } from "./chunks.ts";

/** The notices, for a reader. */
export const NOTICES = "licenses.md";

/** The framework's own licence texts beside the elements, with an extension: a browser shows them. */
export const OWN_LICENCES = ["LICENSE-MIT.txt", "LICENSE-APACHE.txt"] as const;

/**
 * The byte order mark, first in a text for people that holds more than ASCII: a browser then reads UTF-8
 * also where the server names no charset (D235).
 */
export const UTF8_MARK = "\uFEFF";

/** What the bundler says of a package it bundled. */
export interface Licence {
  name: string;
  version: string;
  /** The SPDX identifier of its licence. */
  identifier: string;
  /** Its licence text, with the copyright line. */
  text: string;
}

export interface Notice extends Licence {
  /** The files that hold code of it, by their paths from the notices: `element/<file>`, `chunks/<file>`. */
  files: string[];
}

/**
 * The module with brotli's decoder, below `packages/`: what ships has it inside a script's text (`script-text.ts`).
 */
export const UNPACKER_MODULE = "kernel/brotli/unpacker.ts";

/** What there is to say of brotli, whose decoder is in `UNPACKER_MODULE`: the printed decoder names the version. */
export async function brotliLicence(): Promise<Licence> {
  const beside = join(import.meta.dirname, "..", dirname(UNPACKER_MODULE));
  const printed = await readFile(join(beside, "decoder-wasm.ts"), "utf8");
  const version = /Brotli (\d[\w.]*)'s decoder/.exec(printed)?.[1];
  if (version === undefined) throw new Error("decoder-wasm.ts does not name brotli's version");
  const text = await readFile(join(beside, "LICENSE"), "utf8");
  return { name: "brotli", version, identifier: "MIT", text };
}

/** The package a module of the graph belongs to, if it is one of npm's, or brotli. */
export const packageOfModule = (module: string): string | undefined =>
  module === UNPACKER_MODULE ? "brotli" : /^node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(module)?.[1];

/** Each bundled package with the files that hold it, sorted by name. A package no file holds is left out. */
export function notices(licences: readonly Licence[], graph: Graph): Notice[] {
  const holding = new Map<string, Set<string>>();
  for (const [file, { modules }] of Object.entries(graph))
    for (const module of modules) {
      const name = packageOfModule(module);
      if (name !== undefined)
        holding.set(name, (holding.get(name) ?? new Set()).add(posix.join("element", file)));
    }
  return licences
    .flatMap((licence) => {
      const files = holding.get(licence.name);
      return files === undefined ? [] : [{ ...licence, files: [...files].sort() }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The notices as Markdown: a section for each package, its files, then its licence text. */
export function renderNotices(list: readonly Notice[]): string {
  return [
    `${UTF8_MARK}# Third-party notices`,
    "",
    "The scripts bundle the packages below, each under the licence given, in the files it names.",
    ...list.flatMap(({ name, version, identifier, text, files }) => [
      "",
      `## ${name} ${version} (${identifier})`,
      "",
      `Bundled in: ${files.map((f) => `\`${f}\``).join(", ")}`,
      "",
      text.trim(),
    ]),
    "",
  ].join("\n");
}
