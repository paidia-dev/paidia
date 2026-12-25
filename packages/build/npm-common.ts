/**
 * What the npm packages' builders and checks share (docs/plan.md D35, D82, D148): the table of the
 * twelve packages, the repository's versions and metadata, the rewrite of relative imports of the
 * protocol layer into the scoped packages' names, and the `REUSE.toml` and licence texts each
 * package carries.
 *
 * `PACKAGES` is the one table: each package's name, version train, licence, Nix output, builder,
 * what it holds, its exports where they are fixed (all but the core's, and the JSON Schemas of the
 * protocol), and its peers; `OUTSIDE_SEMVER` lists the subpaths the guarantee leaves out. The builders (`npm.ts`,
 * `npm-framework.ts`, `npm-scoped.ts`), `npm-check.ts`, `dependency-licences.ts` and the release
 * workflow (`node packages/build/npm-common.ts train <train> <tarballs-dir>`) read it; a package
 * added later is one row here and its output in `modules/npm.nix` (`npm-check.ts` fails for a
 * tarball the table lacks, and for a row with no tarball).
 *
 * Two version trains (D82): the framework train (`@paidia/core`, the framework packages,
 * `@paidia/data`, `@paidia/remote`) is `paidia.version` of the root `package.json` (its own
 * `version` is internal); the protocol train (`@paidia/protocol`, `@paidia/worker`) is
 * `paidia.protocolVersion`. The wire's version is `PROTOCOL_VERSION`, the manifest's `manifest` and
 * the methods' names, and a breaking change of it is version 2 (docs/protocol.md §7); the
 * train's major counts breaks of the packages' TypeScript names and nothing else, so a wire
 * version 2 implies a new major, and a new major implies no new wire (D82).
 *
 * The protocol and worker packages read this file (`npm-scoped.ts`), so every language package's
 * workers do (D77): it imports nothing but Node's modules. The core's exports are
 * `npm-exports.ts`, which this file does not import.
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

/**
 * The core package's registry name. npm refused the unscoped `paidia` (2026-12-17, D148); if it is
 * granted later, it is this line.
 */
const CORE = "@paidia/core";

/** The registry names of the packages this repository publishes. */
export const names = {
  core: CORE,
  react: "@paidia/react",
  preact: "@paidia/preact",
  vue: "@paidia/vue",
  svelte: "@paidia/svelte",
  solid: "@paidia/solid",
  angular: "@paidia/angular",
  astro: "@paidia/astro",
  protocol: "@paidia/protocol",
  worker: "@paidia/worker",
  data: "@paidia/data",
  remote: "@paidia/remote",
} as const;

export type PackageId = keyof typeof names;

/** `framework`: `paidia.version`; `protocol`: `paidia.protocolVersion` (D82). */
export type Train = "framework" | "protocol";

/** An `exports` value: a file, or the files by condition. */
export type ExportTarget = string | { readonly [condition: string]: string };

export interface PackageRow {
  readonly id: PackageId;
  readonly train: Train;
  /**
   * The `license` field, the texts `LICENSES/` holds, and the licence of `shared/`: the modules a
   * package of another licence takes from the core's.
   */
  readonly license: {
    readonly expression: string;
    readonly texts: readonly string[];
    readonly shared?: string;
  };
  /** The flake's output that builds it (`modules/npm.nix`). */
  readonly output: `npm-${string}`;
  /** Its builder: `npm.ts` (core), `npm-framework.ts` (framework) or `npm-scoped.ts` (scoped). */
  readonly builder: "core" | "framework" | "scoped";
  /** What it holds: for a framework or scoped package, the directory below `packages/`. */
  readonly holds: string;
  readonly description: string;
  /**
   * The exports of a framework or scoped package, into its own `dist/` or directory, and no
   * others: `npm-check.ts` fails for an export the row does not list and a listed one the package
   * lacks. The core's are `npm-exports.ts`. A subpath exists for the reason written beside it.
   */
  readonly exports?: { readonly [subpath: string]: ExportTarget };
  /**
   * A framework package's framework: required peers that are the site's choice, under the site's
   * own rules, so `dependency-licences.ts` does not count them (like the core's optional peers).
   */
  readonly frameworks?: { readonly [name: string]: string };
  /** Optional peers: a framework package's parts that only some sites use. */
  readonly optionalPeers?: { readonly [name: string]: string };
}

/** A scoped package's module: its declarations and its script. */
const moduleEntry = (file: string) => ({ types: `./${file}.d.ts`, default: `./${file}.js` });

const permissive = { expression: "MIT OR Apache-2.0", texts: ["MIT", "Apache-2.0"] } as const;

/** The packages, in the order the checks read them. */
export const PACKAGES: readonly PackageRow[] = [
  {
    id: "core",
    train: "framework",
    license: permissive,
    output: "npm-core",
    builder: "core",
    holds:
      "the model, the elements, the controls, the static view, the highlighter, the themes, the loader, the catalogues, the Markdown plugins, the test helpers and the Node tools: `dist/` and `cdn/` (D135)",
    description:
      "In-browser code playgrounds: the custom elements, the framework-free model and the build tools of Paidia, for a site's own build",
  },
  {
    id: "react",
    train: "framework",
    license: permissive,
    output: "npm-react",
    builder: "framework",
    holds: "adapters/react",
    description: "Paidia's playgrounds as React components, with hooks over the model",
    exports: {
      ".": "./dist/index.js",
      // The same file for a server component, under the condition React's bundlers set for one.
      "./server": { "react-server": "./dist/server.js", default: "./dist/server.js" },
    },
    frameworks: {
      // A function component takes `ref` as a prop (19).
      react: ">=19",
      // `itemView` and `controlView` draw through `createPortal` and `createRoot` (D124).
      "react-dom": ">=19",
    },
  },
  {
    id: "preact",
    train: "framework",
    license: permissive,
    output: "npm-preact",
    builder: "framework",
    holds: "adapters/preact",
    description: "Paidia's playgrounds as Preact components, with hooks and signals over the model",
    exports: { ".": "./dist/index.js", "./signals": "./dist/signals.js" },
    frameworks: { preact: ">=11" },
    optionalPeers: { "@preact/signals-core": ">=1.9" },
  },
  {
    id: "vue",
    train: "framework",
    license: permissive,
    output: "npm-vue",
    builder: "framework",
    holds: "adapters/vue",
    description: "Paidia's playgrounds as Vue components, with composables over the model",
    exports: {
      ".": "./dist/index.js",
      // Template types of the bare elements, for a site that uses no wrapper.
      "./types": { types: "./dist/generated/elements.d.ts" },
    },
    frameworks: { vue: ">=3.5" },
  },
  {
    id: "svelte",
    train: "framework",
    license: permissive,
    output: "npm-svelte",
    builder: "framework",
    holds: "adapters/svelte",
    description: "Paidia's playgrounds as Svelte 5 components, with runes over the model",
    exports: {
      // Svelte libraries ship components as source: the site's build compiles them.
      ".": {
        types: "./dist/index.d.ts",
        svelte: "./dist/index.js",
        default: "./dist/index.js",
      },
      "./types": { types: "./dist/generated/elements.d.ts" },
    },
    // `createSubscriber` (5.7) is the newest API the package uses (D148).
    frameworks: { svelte: ">=5.7" },
  },
  {
    id: "solid",
    train: "framework",
    license: permissive,
    output: "npm-solid",
    builder: "framework",
    holds: "adapters/solid",
    description: "Paidia's playgrounds as Solid 2 components, with signals over the model",
    // Solid 2 components, plain JavaScript (written with `Dynamic`, no JSX) (D127).
    exports: { ".": "./dist/index.js", "./types": { types: "./dist/generated/elements.d.ts" } },
    frameworks: { "solid-js": ">=2", "@solidjs/web": ">=2" },
  },
  {
    id: "angular",
    train: "framework",
    license: permissive,
    output: "npm-angular",
    builder: "framework",
    holds: "adapters/angular",
    description:
      "Paidia's playgrounds as Angular standalone components, with signals over the model",
    // Partially compiled by ngc (D127): the site's Angular build links it.
    exports: { ".": "./dist/index.js" },
    // An application's Angular must be at least the library's: the declarations are compiled by
    // the version the package is built and tested with, so the floor is its major (D148).
    frameworks: { "@angular/core": ">=22" },
    // Only for `[formField]` of a signal form (`FormValueControl` is a type-only import).
    optionalPeers: { "@angular/forms": ">=22" },
  },
  {
    id: "astro",
    train: "framework",
    license: permissive,
    output: "npm-astro",
    builder: "framework",
    holds: "astro",
    description:
      "The Astro integration of Paidia: playground fences, the playgrounds directory copied with its headers, and the built site verified",
    // The integration runs in Node, at a site's build (`node:url`): no `default` (D150).
    exports: {
      ".": { types: "./dist/index.d.ts", node: "./dist/index.js" },
      "./Playground.astro": "./dist/Playground.astro",
    },
    frameworks: { astro: ">=5" },
  },
  {
    id: "protocol",
    train: "protocol",
    license: permissive,
    output: "npm-protocol",
    builder: "scoped",
    holds: "protocol",
    description:
      "The Paidia package protocol: the manifest, JSON-RPC, the playground/* methods and the items they give, as types and validators",
    exports: {
      // The names a language package, a site or a worker reads (`public.ts`, D150).
      ".": moduleEntry("public"),
      // Every module whole, for the framework's own packages, which import it by this name
      // (`scopedName`): outside the semver guarantee (D150).
      "./internal": moduleEntry("internal"),
      // The JSON Schemas are one subpath each: `schemaExports` adds them.
    },
  },
  {
    id: "worker",
    train: "protocol",
    license: permissive,
    output: "npm-worker",
    builder: "scoped",
    holds: "worker",
    description:
      "serve() and stdioEndpoint() for a Paidia language package's worker written in TypeScript",
    exports: { ".": moduleEntry("index") },
  },
  {
    id: "data",
    train: "framework",
    license: permissive,
    output: "npm-data",
    builder: "scoped",
    holds: "data",
    description:
      "Paidia's pure data, with no DOM and no engine: the fence notation, output snapshots, items as Markdown and HTML, and the message catalogue with its checks",
    exports: { ".": moduleEntry("index") },
  },
  {
    id: "remote",
    train: "framework",
    license: {
      expression: "AGPL-3.0-or-later",
      texts: ["AGPL-3.0-or-later", ...permissive.texts],
      shared: permissive.expression,
    },
    output: "npm-remote",
    builder: "scoped",
    holds: "remote",
    description:
      "The supervisor that runs a site's Paidia engines on a server: admission, limits and a jail for each worker",
    exports: {
      // What an operator or a program that starts a remote uses (`public.ts`, D150).
      ".": moduleEntry("public"),
      // A remote for a package's own tests (`startEngineServer`): outside the semver guarantee.
      "./testing": moduleEntry("testing"),
    },
  },
];

/** The row of a package. */
export function row(id: PackageId): PackageRow {
  const found = PACKAGES.find((p) => p.id === id);
  if (found === undefined) throw new Error(`no package ${id}`);
  return found;
}

/**
 * The subpaths outside the semver guarantee (D150): each is documented as such (`docs/building.md`,
 * `docs/guide.md`), and the API baseline records their names, not their members. A subpath is
 * here for a reason: a tool for a package's own tests or a name the framework's own packages
 * import, never a name a site or a language package's runtime code needs.
 */
export const OUTSIDE_SEMVER: readonly { id: PackageId; subpath: string; reason: string }[] = [
  {
    id: "core",
    subpath: "./testing/node",
    reason: "an engine with an injected launcher, for a package's own tests under Node",
  },
  {
    id: "core",
    subpath: "./fences",
    reason: "the one fence transform that `@paidia/astro` is built on",
  },
  {
    id: "protocol",
    subpath: "./internal",
    reason: "every module of the layer, for the framework's own packages",
  },
  {
    id: "remote",
    subpath: "./testing",
    reason: "a remote on a loopback port, for a package's own tests",
  },
];

/** The version of a package: its train's. */
export function versionOf(repo: Repo, id: PackageId): string {
  return row(id).train === "framework" ? repo.paidia.version : repo.paidia.protocolVersion;
}

export const PROJECT = "https://github.com/paidia-dev/paidia";

/** The repository, in the form npm's provenance check reads. */
export const REPOSITORY = `git+${PROJECT}.git`;

/** The tag that a package's version is released under (.github/workflows/release.yml). */
export const tagOf = (repo: Repo, id: PackageId) =>
  `${row(id).train === "framework" ? "v" : "protocol-v"}${versionOf(repo, id)}`;

/** The address of a document, for a README: npm's site shows it apart from the repository. `pinTree` gives it its tag. */
export const document = (file: string) => `${PROJECT}/blob/main/docs/${file}`;

/**
 * `text` with each address of a file of the repository on `main` at `tag` instead: what a package
 * says of itself holds for its version, not for what `main` became since.
 */
export const pinned = (text: string, tag: string) =>
  text.replace(
    /(github\.com\/paidia-dev\/paidia\/(?:blob|tree)|raw\.githubusercontent\.com\/paidia-dev\/paidia)\/main\//g,
    `$1/${tag}/`,
  );

/**
 * `pinned` for each text of a finished package. Not for `cdn/`, whose files are named by their
 * hash: `npm-check.ts` finds an address on `main` in any file.
 */
export async function pinTree(dir: string, tag: string) {
  for (const path of await readdir(dir, { recursive: true })) {
    if (path.startsWith("cdn/") || !/\.(jsx?|ts|json|svelte|astro|md|txt)$/.test(path)) continue;
    const before = await readFile(join(dir, path), "utf8");
    const after = pinned(before, tag);
    if (after !== before) await writeFile(join(dir, path), after);
  }
}

/**
 * The fields npm reads to publish a package: public access (npm makes a scoped package restricted
 * unless told), the repository with the package's directory, against which npm checks its
 * provenance, and the two links its site shows. The core's directory is that of its model.
 */
export function publishing(id: PackageId) {
  const p = row(id);
  return {
    homepage: `${PROJECT}#readme`,
    bugs: `${PROJECT}/issues`,
    repository: {
      type: "git",
      url: REPOSITORY,
      directory: `packages/${p.builder === "core" ? "core" : p.holds}`,
    },
    publishConfig: { access: "public" },
  };
}

/** The licence of each package: the `license` field (what the check compares), and its texts. */
export const licenses = Object.fromEntries(PACKAGES.map((p) => [p.id, p.license])) as Record<
  PackageId,
  PackageRow["license"]
>;

/**
 * The name `npm pack` gives a package's tarball before its version and `.tgz`:
 * `@paidia/core` is `paidia-core`.
 */
export const tarballStem = (id: PackageId) => names[id].replace("@", "").replace("/", "-");

/** The package a tarball's file name is, or `undefined` for one the table lacks. */
export function packageOfTarball(file: string): PackageId | undefined {
  if (!file.endsWith(".tgz")) return undefined;
  const stem = file.replace(/-\d+\.\d+\.\d+[^/]*\.tgz$/, "");
  return PACKAGES.find((p) => tarballStem(p.id) === stem)?.id;
}

/** The version range a dependent package gives the protocol layer. */
export const protocolRange = (repo: Repo) => `^${repo.paidia.protocolVersion}`;

/**
 * The range a package gives a sibling whose subpath outside the semver guarantee it imports
 * (`OUTSIDE_SEMVER`): that sibling's exact version, as Angular's and Vue's packages pin theirs.
 * Such a subpath may change in any release, so only the version built with it is known to work
 * (D150). `npm-check.ts` fails a tarball that imports one under another range.
 */
export const exactRange = (repo: Repo, id: PackageId) => versionOf(repo, id);

/** Whether `range` names one version, as `exactRange` gives it. */
export const isExact = (range: string) => /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(range);

/**
 * The version range a framework package gives the core, its peer: one copy of the kernel on a page
 * (D135), the site's own, of the same train.
 */
export const coreRange = (repo: Repo) => `^${repo.paidia.version}`;

/**
 * What the module at `path`, below `packages/`, is imported as when a scoped package holds it:
 * `protocol/public.ts` is `@paidia/protocol`, any other module of the protocol layer is
 * `@paidia/protocol/internal` (D150: the framework's own packages import everything of the layer
 * by that one name), `worker/index.ts` is `@paidia/worker`. `undefined` for any other module.
 */
export function scopedName(path: string): string | undefined {
  const [, part, file] = /^(protocol|worker)\/([a-z0-9-]+)\.(?:js|ts)$/.exec(path) ?? [];
  if (part === "protocol") return file === "public" ? names.protocol : `${names.protocol}/internal`;
  return part === "worker" && file === "index" ? names.worker : undefined;
}

/**
 * Relative imports of the protocol layer become the scoped packages' names
 * (`scopedName`). Applied to what the compiler writes: the `.js` of the scoped
 * packages, and every `.d.ts`.
 */
export function rewriteImports(source: string): string {
  return source.replace(
    /(["'])(?:\.\.?\/)+((?:protocol|worker)\/[a-z0-9-]+\.(?:js|ts))\1/g,
    (all, quote: string, path: string) => {
      const name = scopedName(path);
      return name === undefined ? all : `${quote}${name}${quote}`;
    },
  );
}

/** Rewrites the imports of every compiled file under `dir` (see `rewriteImports`). */
export async function rewriteTree(dir: string) {
  for (const path of await readdir(dir, { recursive: true })) {
    const file = join(dir, path);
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
 * `extra` lists files that are another licence (the generated shims, say), with whose they are if not
 * ours; `shared/` is under the row's `shared`.
 */
export async function writeLicences(
  dir: string,
  id: PackageId,
  extra: { path: string[]; license: string; holder?: string }[] = [],
) {
  const { expression, texts, shared } = licenses[id];
  const others = shared ? [{ path: ["shared/**"], license: shared }, ...extra] : extra;
  await mkdir(join(dir, "LICENSES"), { recursive: true });
  for (const text of texts)
    await copyFile(join(root, "LICENSES", `${text}.txt`), join(dir, "LICENSES", `${text}.txt`));
  const annotation = (path: string[], license: string, aggregate: boolean, holder = copyright) =>
    `[[annotations]]
path = [${path.map((p) => `"${p}"`).join(", ")}]
precedence = "${aggregate ? "aggregate" : "override"}"
SPDX-FileCopyrightText = "${holder}"
${tag} = "${license}"
`;
  await writeFile(
    join(dir, "REUSE.toml"),
    `version = 1\n\n${[annotation(["**"], expression, true), ...others.map((e) => annotation(e.path, e.license, false, e.holder))].join("\n")}`,
  );
}

/**
 * The protocol package's JSON Schemas as exports, one subpath for each file name (no export of a
 * package is a pattern, D148): `./schemas/items.v1.json` is `schemas/items.v1.json`.
 */
export function schemaExports(files: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    files
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => [`./schemas/${name}`, `./schemas/${name}`]),
  );
}

/**
 * The directories of the core package whose scripts hold third-party code: `cdn/` in the elements,
 * `dist/` in the build's parser of pages (D176). `licenses.json` and `licenses.md` in each say whose
 * code is in which file, by its path from there (D150).
 */
export const BUNDLING = ["cdn", "dist"] as const;
export type Bundling = (typeof BUNDLING)[number];

/** The notices of `folder` in the package at `dir`, as a file of this extension. */
export const noticesFile = (dir: string, folder: Bundling, extension: "json" | "md"): string =>
  join(dir, folder, `licenses.${extension}`);

/**
 * The `REUSE.toml` annotations of the scripts of `folder` that hold third-party code: each file is the
 * package's licence and every bundled package's, as `(MIT OR Apache-2.0) AND MIT` (D150).
 */
export function bundledLicences(
  folder: Bundling,
  bundled: readonly { identifier: string; files: readonly string[] }[],
): { path: string[]; license: string }[] {
  const byFile = new Map<string, Set<string>>();
  for (const { identifier, files } of bundled)
    for (const file of files) byFile.set(file, (byFile.get(file) ?? new Set()).add(identifier));
  const byExpression = new Map<string, string[]>();
  for (const [file, ids] of [...byFile].sort(([a], [b]) => a.localeCompare(b))) {
    const expression = `(${licenses.core.expression}) AND ${[...ids].sort().join(" AND ")}`;
    byExpression.set(expression, [...(byExpression.get(expression) ?? []), `${folder}/${file}`]);
  }
  return [...byExpression].map(([license, path]) => ({ path, license }));
}

/** The tarballs in `files` (names in one directory) of the packages of `train`, or the first missing. */
export function trainTarballs(
  train: Train,
  files: readonly string[],
): { ok: true; files: string[] } | { ok: false; missing: string } {
  const found: string[] = [];
  for (const p of PACKAGES.filter((p) => p.train === train)) {
    const file = files.find((f) => packageOfTarball(f) === p.id);
    if (file === undefined) return { ok: false, missing: names[p.id] };
    found.push(file);
  }
  return { ok: true, files: found };
}

/**
 * The tarballs in a directory of the packages of a train, one path per line, for the release
 * workflow; it fails for a package of the train with no tarball:
 *
 *   node packages/build/npm-common.ts train framework|protocol <tarballs-dir>
 */
if (import.meta.main) {
  const [command, train, dir] = process.argv.slice(2);
  if (command !== "train" || (train !== "framework" && train !== "protocol") || !dir) {
    console.error("usage: npm-common.ts train framework|protocol <tarballs-dir>");
    process.exit(2);
  }
  const found = trainTarballs(train, await readdir(dir));
  if (!found.ok) {
    console.error(`npm-common: no tarball of ${found.missing} in ${dir}`);
    process.exit(1);
  }
  console.log(found.files.map((f) => join(dir, f)).join("\n"));
}
