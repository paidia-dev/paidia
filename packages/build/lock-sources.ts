/**
 * Where the locks fetch from (docs/plan.md D102). Nix and npm take a package from the address that its
 * entry in a lock names, checked by the hash beside it, so whoever changes both chooses the code. This
 * reads every `package-lock.json`, `npm-shrinkwrap.json` and `Cargo.lock` below a directory, also one with
 * something before that name (`ty.Cargo.lock`), and asks no network:
 *
 *   node packages/build/lock-sources.ts <root>
 *
 * `<root>` holds the tracked files alone, as `checks.lock-sources` gives it: in a checkout, `node_modules`
 * has locks of others.
 *
 * An npm entry is one of these, or a problem:
 *
 * - the package that its place names, at `https://registry.npmjs.org/<name>/-/<name>-<version>.tgz`, with a
 *   SHA-512. The name is its folder's, or for an alias the one that a package of the lock asks for
 *   (`"typescript-7": "npm:typescript@…"`);
 * - an `@paidia/*` package linked from the store (`file:.paidia-<name>`);
 * - an `@paidia/*` package of a template at its address on npm, without a hash: its archive changes with each
 *   commit, and Nix takes it from the store (packages/build/template-locks.ts, D212);
 * - a link to a directory of the project, and that directory's own entry.
 *
 * A crate is one of the project's own, without a source, or from crates.io with its checksum.
 *
 * It imports nothing but Node's modules: `paidia-dev/languages` runs it from this flake's source on its own
 * locks.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REGISTRY = "https://registry.npmjs.org/";
const CRATES = "registry+https://github.com/rust-lang/crates.io-index";
/** A version: one that holds a path would lead to another package. */
const VERSION = /^[0-9A-Za-z.+-]+$/;
const SHA512 = /^sha512-[A-Za-z0-9+/]{86}==$/;

interface Entry {
  name?: string;
  version?: string;
  resolved?: string;
  integrity?: string;
  link?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** What is wrong with the addresses of an npm lock; `template`: its `@paidia/*` may lack a hash. */
export function npmProblems(text: string, template = false): string[] {
  const lock = JSON.parse(text) as { lockfileVersion?: number; packages?: Record<string, Entry> };
  const { packages } = lock;
  if (lock.lockfileVersion !== 3 || packages === undefined)
    return [`its lockfileVersion is ${lock.lockfileVersion}, not 3`];
  const entries = Object.entries(packages);
  const asked = new Set(
    entries.flatMap(([, entry]) =>
      [
        entry.dependencies,
        entry.devDependencies,
        entry.optionalDependencies,
        entry.peerDependencies,
      ].flatMap((wanted) =>
        Object.entries(wanted ?? {}).map(([folder, range]) => `${folder} ${range}`),
      ),
    ),
  );
  const isAlias = (folder: string, name: string) =>
    [...asked].some((wanted) => wanted.startsWith(`${folder} npm:${name}@`));
  const linked = new Set(entries.flatMap(([, { link, resolved }]) => (link ? [resolved] : [])));

  return entries.flatMap(([place, entry]) => {
    if (place === "") return [];
    const { version, resolved, integrity } = entry;
    const [folder] = place.split("node_modules/").slice(-1);
    // A directory of the project: what a link leads to.
    if (folder === undefined || !place.includes("node_modules/"))
      return linked.has(place) && resolved === undefined ? [] : [`${place}: nothing links to it`];
    if (entry.link)
      return resolved !== undefined &&
        Object.hasOwn(packages, resolved) &&
        !resolved.includes("node_modules/")
        ? []
        : [`${place}: a link to ${resolved}, which is no directory of the project`];
    const name = entry.name ?? folder;
    if (name !== folder && !isAlias(folder, name))
      return [`${place}: it is ${name}, and no package of the lock asks for that`];
    const own = name.startsWith("@paidia/");
    if (own && resolved === `file:.paidia-${name.slice("@paidia/".length)}`) return [];
    if (!VERSION.test(version ?? "")) return [`${place}: its version is ${version}`];
    const address = `${REGISTRY}${name}/-/${name.split("/").at(-1)}-${version}.tgz`;
    if (resolved !== address) return [`${place}: from ${resolved}, not ${address}`];
    if (integrity === undefined && own && template) return [];
    return SHA512.test(integrity ?? "") ? [] : [`${place}: its integrity is ${integrity}`];
  });
}

/** The lines that Cargo writes into a lock, beside the empty ones: any other could be a source that is not seen. */
const CARGO_LINE =
  /^(?:#.*|version = [34]|\[\[package\]\]|(?:name|version|source|checksum) = "[^"\\]*"|dependencies = \[| "[^"\\]*",|\])?$/;

/** What is wrong with the sources of a Cargo lock. */
export function cargoProblems(text: string): string[] {
  const strange = text.split("\n").filter((line) => !CARGO_LINE.test(line));
  if (strange.length > 0) return strange.map((line) => `a line that is not Cargo's: ${line}`);
  return text
    .split("[[package]]\n")
    .slice(1)
    .flatMap((crate) => {
      const field = (name: string) => new RegExp(`^${name} = "(.*)"$`, "m").exec(crate)?.[1];
      const source = field("source");
      const checksum = field("checksum") ?? "";
      const name = `${field("name")} ${field("version")}`;
      if (source === undefined) return [];
      if (!/^[\w-]+ [0-9A-Za-z.+-]+$/.test(name))
        return [`${name}: no crate has that name or version`];
      if (source !== CRATES) return [`${name}: from ${source}, not crates.io`];
      return /^[0-9a-f]{64}$/.test(checksum) ? [] : [`${name}: its checksum is "${checksum}"`];
    });
}

/** Every lock below `root`, by its path there. */
export const locksOf = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: "utf8" }).filter((path) =>
    /(?:package-lock\.json|npm-shrinkwrap\.json|Cargo\.lock)$/.test(path),
  );

if (import.meta.main) {
  const [root] = process.argv.slice(2);
  if (!root) {
    console.error("usage: lock-sources.ts <root>");
    process.exit(2);
  }
  const locks = locksOf(root);
  const problems = locks.flatMap((lock) => {
    const text = readFileSync(join(root, lock), "utf8");
    const found = lock.endsWith("Cargo.lock")
      ? cargoProblems(text)
      : npmProblems(text, lock.startsWith("templates/"));
    return found.map((problem) => `${lock}: ${problem}`);
  });
  if (locks.length === 0) problems.push(`no lock below ${root}`);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`lock-sources: ${locks.length} locks fetch from their registries alone`);
}
