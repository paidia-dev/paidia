/**
 * What the npm packages' builders share (docs/plan.md D35, D82): the
 * repository's versions and metadata, the licence of each package, the
 * rewrite of relative imports of the protocol layer into the scoped packages'
 * names, and the `REUSE.toml` and licence texts each package carries.
 *
 * Two version trains (D82): `paidia`, `@paidia/data` and `@paidia/remote`
 * share `paidia.version` of the root `package.json` (its own `version` is
 * internal); `@paidia/protocol` and `@paidia/worker` share
 * `paidia.protocolVersion`
 * (its major is the protocol's version).
 */
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const root = join(import.meta.dirname, "..", "..");

export interface Repo {
  version: string;
  description: string;
  keywords: string[];
  repository: unknown;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  paidia: { version: string; protocolVersion: string };
}

export async function readRepo(): Promise<Repo> {
  return JSON.parse(await readFile(join(root, "package.json"), "utf8")) as Repo;
}

/** The registry names of the packages this repository publishes. */
export const names = {
  main: "paidia",
  protocol: "@paidia/protocol",
  data: "@paidia/data",
  worker: "@paidia/worker",
  remote: "@paidia/remote",
} as const;

export type PackageId = keyof typeof names;

const permissive = "MIT OR Apache-2.0";

/** The `license` field of each package (what the check compares), and the texts it holds. */
export const licenses: Record<PackageId, { expression: string; texts: string[] }> = {
  main: {
    expression: permissive,
    texts: ["MIT", "Apache-2.0"],
  },
  protocol: { expression: permissive, texts: ["MIT", "Apache-2.0"] },
  data: { expression: permissive, texts: ["MIT", "Apache-2.0"] },
  worker: { expression: permissive, texts: ["MIT", "Apache-2.0"] },
  remote: { expression: "AGPL-3.0-or-later", texts: ["AGPL-3.0-or-later"] },
};

/** The version range a dependent package gives the protocol layer. */
export const protocolRange = (repo: Repo) => `^${repo.paidia.protocolVersion}`;

/**
 * Relative imports of the protocol layer become the scoped packages' names:
 * `../protocol/index.js` is `@paidia/protocol`, `../protocol/text.ts`
 * is `@paidia/protocol/text`, `../worker/index.js` is
 * `@paidia/worker`. Applied to compiled `.js`, `.jsx` and `.d.ts`.
 */
export function rewriteImports(source: string): string {
  return source.replace(
    /(["'])(?:\.\.?\/)+(protocol|worker)\/([a-z-]+)\.(?:js|ts)\1/g,
    (_all, quote: string, part: string, file: string) => {
      const base = `@paidia/${part}`;
      return `${quote}${file === "index" ? base : `${base}/${file}`}${quote}`;
    },
  );
}

export async function* walk(
  dir: string,
  skip: (path: string) => boolean = () => false,
): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (skip(path)) continue;
    if (entry.isDirectory()) yield* walk(path, skip);
    else yield path;
  }
}

/** Rewrites the imports of every compiled file under `dir` (see `rewriteImports`). */
export async function rewriteTree(dir: string, skip?: (path: string) => boolean) {
  for await (const file of walk(dir, skip)) {
    if (!/\.(js|jsx|d\.ts)$/.test(file)) continue;
    const before = await readFile(file, "utf8");
    const after = rewriteImports(before);
    if (after !== before) await writeFile(file, after);
  }
}

// The header's own words, written so that `reuse lint` does not read them as this file's.
const tag = ["SPDX", "License", "Identifier"].join("-");
const copyright = "2026 The Paidia contributors";

/**
 * Writes the licence texts a package holds, and its `REUSE.toml`: every file
 * is under the package's licence, so a check of `reuse lint` on the unpacked
 * tarball finds what the repository's own `REUSE.toml` says of its sources.
 * `extra` lists files that are another licence (the generated shims, say).
 */
export async function writeLicences(
  dir: string,
  id: PackageId,
  extra: { path: string[]; license: string }[] = [],
) {
  const { expression, texts } = licenses[id];
  await mkdir(join(dir, "LICENSES"), { recursive: true });
  for (const text of texts)
    await copyFile(join(root, "LICENSES", `${text}.txt`), join(dir, "LICENSES", `${text}.txt`));
  const annotation = (path: string[], license: string, aggregate: boolean) =>
    `[[annotations]]
path = [${path.map((p) => `"${p}"`).join(", ")}]
precedence = "${aggregate ? "aggregate" : "override"}"
SPDX-FileCopyrightText = "${copyright}"
${tag} = "${license}"
`;
  await writeFile(
    join(dir, "REUSE.toml"),
    `version = 1\n\n${[annotation(["**"], expression, true), ...extra.map((e) => annotation(e.path, e.license, false))].join("\n")}`,
  );
}

/** The `exports` of the scoped protocol package: `.` and each module of the layer as a subpath. */
export function moduleExports(modules: string[]) {
  const entry = (file: string) => ({ types: `./${file}.d.ts`, default: `./${file}.js` });
  return {
    ".": entry("index"),
    ...Object.fromEntries(modules.filter((m) => m !== "index").map((m) => [`./${m}`, entry(m)])),
  };
}
