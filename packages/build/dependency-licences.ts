/**
 * The licences of what ships (.claude/rules/licences.md, docs/decisions/D73.md): every package a published
 * npm package depends on, directly or through others, is under a licence of the list for what
 * ships (`SHIPPED`); the remote's packages also take the GPL-compatible ones (`REMOTE`).
 *
 *   node packages/build/dependency-licences.ts <tarballs-dir> <package-lock.json>
 *
 * The published packages are the tarballs of `packages.npm-tarballs`; each one's edges are its
 * `dependencies`, its `optionalDependencies` (npm installs them) and the `peerDependencies` its
 * `peerDependenciesMeta` does not mark optional, and so on through the lock, whose entries are
 * resolved as Node resolves a module (the nearest `node_modules` first). The versions are the
 * locked ones: a site that installs the packages resolves their ranges afresh, and may get
 * newer versions under other licences. A licence is the lock's `license` field, an SPDX
 * expression: `OR` passes if one side does, `AND` needs both, `WITH` needs an exception of
 * `EXCEPTIONS` (which only add permissions). A missing or unknown licence, or a package the
 * lock lacks, fails with the package's name.
 *
 * What a tarball's code imports is declared: every bare specifier of each of its `.js` and `.mjs`
 * files (`dist/`, `cdn/`, and the scoped packages' modules) names a Node built-in, the package
 * itself, or one of its dependencies or peers: a development dependency that the code imports fails.
 * What a script holds of other packages, a development dependency among them (parse5, D176), is in the
 * package's notices (`BUNDLING`), and each licence there is held to the same list.
 *
 * Not counted: optional peers (`markdown-it` and `vite` of the core, `@preact/signals-core` and
 * `@angular/forms`) and a framework package's framework (React, Preact, Vue, Svelte, Solid,
 * Angular, Astro: its `frameworks`, required peers), which are the site's choice and come under
 * the site's own rules, and what only builds or tests the
 * packages (`devDependencies`), which never ships. The list holds code licences: fonts and data
 * (OFL-1.1, the W3C Document licence) are allowed there but judged by hand.
 *
 * It prints nothing when every licence passes.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsed } from "../element/syntax-tree.ts";
import { BUNDLING, names, noticesFile, PACKAGES } from "./npm-common.ts";

/** What ships: the permissive licences of that list. */
export const SHIPPED: ReadonlySet<string> = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "PSF-2.0",
  "Python-2.0",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);

/** The remote (AGPL-3.0-or-later): also what combines with the GPL-3.0. */
export const REMOTE: ReadonlySet<string> = new Set([
  ...SHIPPED,
  "AGPL-3.0-or-later",
  "GPL-2.0-or-later",
  "GPL-3.0-or-later",
  "LGPL-2.1-or-later",
  "LGPL-3.0-only",
  "LGPL-3.0-or-later",
  "MPL-2.0",
]);

/** The exceptions that only add permissions: `X WITH` one of them is judged by `X`. */
const EXCEPTIONS: ReadonlySet<string> = new Set([
  "Classpath-exception-2.0",
  "GCC-exception-3.1",
  "LLVM-exception",
]);

/**
 * Whether an SPDX expression is allowed by a list: `OR` passes if one side does, `AND` needs
 * both, `X WITH exception` passes if `X` does and the exception is in `EXCEPTIONS`. A missing,
 * empty or malformed expression fails.
 */
export function passes(expression: unknown, allowed: ReadonlySet<string>): boolean {
  if (typeof expression !== "string") return false;
  const tokens = [...expression.matchAll(/[()]|[^\s()]+/g)].map(([token]) => token);
  const word = (token: string | undefined): token is string =>
    token !== undefined && !/^(?:[()]|AND|OR|WITH)$/.test(token);
  let at = 0;
  const or = (): boolean => {
    let ok = and();
    while (tokens[at] === "OR") {
      at++;
      ok = and() || ok;
    }
    return ok;
  };
  const and = (): boolean => {
    let ok = term();
    while (tokens[at] === "AND") {
      at++;
      ok = term() && ok;
    }
    return ok;
  };
  const term = (): boolean => {
    const token = tokens[at++];
    let ok: boolean;
    if (token === "(") {
      ok = or();
      if (tokens[at++] !== ")") throw new SyntaxError(expression);
    } else if (word(token)) ok = allowed.has(token);
    else throw new SyntaxError(expression);
    if (tokens[at] === "WITH") {
      const exception = tokens[at + 1];
      if (!word(exception)) throw new SyntaxError(expression);
      ok &&= EXCEPTIONS.has(exception);
      at += 2;
    }
    return ok;
  };
  try {
    return or() && at === tokens.length;
  } catch {
    return false;
  }
}

/** A package's manifest, or a lock entry: the fields the walk reads. */
export interface Manifest {
  name?: string;
  version?: string;
  license?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

export interface Lock {
  packages: Record<string, Manifest>;
}

/** A package of a closure: its name, its version and its licence as the lock gives them. */
export interface Dependency {
  name: string;
  version: string;
  license: unknown;
}

/**
 * The names npm installs for a package: its dependencies, optional ones too, and its required
 * peers, but a framework package's framework (`frameworks` of its row of `PACKAGES`), which is the
 * site's choice.
 */
function edges(manifest: Manifest): string[] {
  const framework = PACKAGES.find((p) => names[p.id] === manifest.name)?.frameworks ?? {};
  const peers = Object.keys(manifest.peerDependencies ?? {}).filter(
    (name) => manifest.peerDependenciesMeta?.[name]?.optional !== true && !(name in framework),
  );
  return [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
    ...peers,
  ];
}

/** The lock's key for `name` as seen from the package at `from` (`""`: the project's root). */
function resolve(lock: Lock, from: string, name: string): string | undefined {
  for (let dir = from; ; ) {
    const key = `${dir === "" ? "" : `${dir}/`}node_modules/${name}`;
    if (key in lock.packages) return key;
    if (dir === "") return undefined;
    dir = dir.slice(0, Math.max(0, dir.lastIndexOf("/node_modules/")));
  }
}

/**
 * Every package `root` depends on, directly or through others: the published packages from
 * their manifests, the rest from the lock. A name the lock lacks is a problem.
 */
export function closure(
  root: Manifest,
  published: readonly Manifest[],
  lock: Lock,
): { dependencies: Dependency[]; problems: string[] } {
  const own = new Map(published.map((m) => [m.name, m]));
  const seen = new Map<string, Dependency>();
  const problems: string[] = [];
  const visit = (from: string, manifest: Manifest) => {
    for (const name of edges(manifest)) {
      const mine = own.get(name);
      if (mine !== undefined) {
        if (seen.has(name)) continue;
        seen.set(name, { name, version: mine.version ?? "", license: mine.license });
        visit("", mine);
        continue;
      }
      const key = resolve(lock, from, name);
      if (key === undefined) {
        problems.push(`${name} (needed by ${manifest.name}) is not in the lock`);
        continue;
      }
      if (seen.has(key)) continue;
      const entry = lock.packages[key] ?? {};
      seen.set(key, { name, version: entry.version ?? "", license: entry.license });
      visit(key, { ...entry, name: entry.name ?? name });
    }
  };
  visit("", root);
  return { dependencies: [...seen.values()], problems };
}

/** What fails for the published packages: each closure against its package's list. */
export function check(published: readonly Manifest[], lock: Lock): string[] {
  return published.flatMap((root) => {
    const allowed = root.name === names.remote ? REMOTE : SHIPPED;
    const { dependencies, problems } = closure(root, published, lock);
    return [
      ...problems,
      ...dependencies
        .filter((d) => !passes(d.license, allowed))
        .map(
          (d) =>
            `${d.name}@${d.version}: licence ${typeof d.license === "string" ? d.license : "missing"}`,
        ),
    ].map((p) => `${root.name}: ${p}`);
  });
}

/** The package a bare specifier names (`@scope/name/sub` is `@scope/name`), or `undefined` for a path, a URL or a Node built-in. */
function packageOf(specifier: string): string | undefined {
  if (/^(?:[./]|[a-z][a-z0-9+.-]*:)/.test(specifier) || isBuiltin(specifier)) return undefined;
  const parts = specifier.split("/");
  return (specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)).join("/");
}

/** The literal specifiers a module imports or re-exports, statically or with `import()`. */
function specifiers(code: string): string[] {
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) for (const child of node) walk(child);
    else if (node !== null && typeof node === "object") {
      const { type, source } = node as { type?: unknown; source?: unknown };
      if (
        /^(?:ImportDeclaration|ExportAllDeclaration|ExportNamedDeclaration|ImportExpression)$/.test(
          String(type),
        ) &&
        source !== null &&
        typeof source === "object" &&
        "value" in source &&
        typeof source.value === "string"
      )
        found.push(source.value);
      for (const child of Object.values(node)) walk(child);
    }
  };
  walk(parsed(code).body);
  return found;
}

/** The packages a published package's modules import that its manifest does not declare. */
export function undeclaredImports(
  manifest: Manifest,
  modules: readonly { path: string; code: string }[],
): string[] {
  const declared = new Set([
    manifest.name,
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ]);
  return modules.flatMap(({ path, code }) =>
    [...new Set(specifiers(code).map(packageOf))]
      .filter((name) => name !== undefined && !declared.has(name))
      .map((name) => `${manifest.name}: ${path} imports ${name}, which it does not declare`),
  );
}

/** The bundled packages whose licence is not of the list. */
export const bundledProblems = (
  { name }: Manifest,
  notices: readonly { name: string; version: string; identifier: string }[],
): string[] =>
  notices
    .filter(({ identifier }) => !passes(identifier, name === names.remote ? REMOTE : SHIPPED))
    .map(
      (held) => `${name}: ${held.name}@${held.version}, which it holds: licence ${held.identifier}`,
    );

if (import.meta.main) {
  const [tarballs, lockFile] = process.argv.slice(2);
  if (!tarballs || !lockFile) {
    console.error("usage: dependency-licences.ts <tarballs-dir> <package-lock.json>");
    process.exit(2);
  }
  const work = mkdtempSync(join(tmpdir(), "dependency-licences-"));
  const problems: string[] = [];
  const published = readdirSync(tarballs)
    .filter((f) => f.endsWith(".tgz"))
    .map((f) => {
      const dir = join(work, f);
      mkdirSync(dir);
      const tar = spawnSync("tar", ["-xzf", join(tarballs, f), "-C", dir, "--strip-components=1"], {
        encoding: "utf8",
      });
      if (tar.status !== 0) throw new Error(`${f}: ${tar.stderr}`);
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
      const modules = readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((path) => /\.m?js$/.test(path))
        .map((path) => ({ path, code: readFileSync(join(dir, path), "utf8") }));
      problems.push(...undeclaredImports(manifest, modules));
      for (const file of BUNDLING.map((folder) => noticesFile(dir, folder, "json")))
        if (existsSync(file))
          problems.push(...bundledProblems(manifest, JSON.parse(readFileSync(file, "utf8"))));
      return manifest;
    });
  if (published.length === 0) {
    console.error(`dependency-licences: no tarball in ${tarballs}`);
    process.exit(1);
  }
  const lock = JSON.parse(readFileSync(lockFile, "utf8")) as Lock;
  problems.push(...new Set(check(published, lock)));
  if (problems.length > 0) {
    console.error(`dependency-licences:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    process.exit(1);
  }
}
