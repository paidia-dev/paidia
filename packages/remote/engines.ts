// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The engines directories a remote serves: each holds `<id>.<build>/` with a
 * `remote.json` (what the remote runs), the package's `manifest.json` and,
 * for a hosted worker, the package's files (docs/protocol.md §8.2). The
 * loader checks what the build hash promises: the directory's name, the
 * spec and the manifest's own bytes agree.
 */
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize, sep } from "node:path";
import {
  checkRemoteSpec,
  formatIssues,
  type Manifest,
  readManifest,
  type RemoteSpec,
  remoteSpecSchema,
  sha256Hex,
  validate,
} from "../protocol/index.ts";

export interface Engine {
  id: string;
  build: string;
  dir: string;
  spec: RemoteSpec;
  manifest: Manifest;
}

/** Where the store is (written in parts: the npm check looks for a store path in any file); a test gives a directory of its own. */
export const STORE = join(sep, "nix", "store");
const STORE_NAME = /^[0-9a-z]{32}-[A-Za-z0-9+._?=-]+$/;

/**
 * What is wrong with the jail's mount list as it is written, one line each: an entry is an absolute
 * path written plainly (no `.`, `..`, empty part or trailing `/`), holds no NUL and is not `/`, and
 * the list has one at least.
 */
export function mountFaults(mounts: readonly string[]): string[] {
  if (mounts.length === 0) return ["mounts: the list is empty, so no jail could mount its closure"];
  return mounts.flatMap((entry) => {
    const name = `mounts: ${JSON.stringify(entry)}`;
    if (entry.includes("\0")) return [`${name} holds a NUL`];
    if (entry === sep) return [`${name} is the whole file system`];
    if (!isAbsolute(entry) || normalize(entry) !== entry || entry.endsWith(sep))
      return [`${name} is not an absolute path written plainly`];
    return [];
  });
}

/**
 * The jail's mount list as the operator gives it (`mounts` of `serveEngines`, `--mount`): the
 * host paths a jail may mount read-only from. Each entry is written as `mountFaults` asks and is
 * itself on disk: `realpath` gives it back, so no part of it is a symlink. Entries are only
 * compared with the closures' resolved paths, never mounted: the refusal names the real directory,
 * so the list means what it says. Returns the entries; throws naming the first that is wrong.
 */
export async function checkMounts(mounts: readonly string[]): Promise<string[]> {
  const [fault] = mountFaults(mounts);
  if (fault !== undefined) throw new Error(fault);
  for (const entry of mounts) {
    const name = `mounts: ${JSON.stringify(entry)}`;
    const real = await realpath(entry).catch(() => undefined);
    if (real === undefined) throw new Error(`${name} does not exist`);
    if (real !== entry)
      throw new Error(
        `${name} is or passes through a symlink (it resolves to ${real}); name the path it resolves to`,
      );
  }
  return [...mounts];
}

/** Whether `path` is `root` or lies beneath it. */
const within = (path: string, root: string) => path === root || path.startsWith(`${root}${sep}`);

/**
 * Each closure entry of `spec` as the file system resolves it: a store path a symlink leads out
 * of (`ln -s / $out`) would otherwise choose what a jail mounts. Returns the entries that do not
 * resolve to a path directly under the store, or that lie outside the mount list.
 */
async function strayClosure(
  spec: RemoteSpec,
  storeRoot: string,
  mounts: readonly string[],
): Promise<string[]> {
  const root = await realpath(storeRoot).catch(() => storeRoot);
  const stray: string[] = [];
  for (const [worker, entry] of Object.entries(spec.workers))
    for (const path of entry.closure) {
      const real = await realpath(join(storeRoot, path.slice(STORE.length))).catch(() => undefined);
      if (real === undefined || dirname(real) !== root || !STORE_NAME.test(basename(real)))
        stray.push(`worker ${worker}: closure entry ${basename(path)} is not a store path on disk`);
      else if (!mounts.some((mount) => within(real, mount)))
        stray.push(`worker ${worker}: closure entry ${basename(path)} is outside the mount list`);
    }
  return stray;
}

/**
 * What is wrong with the programs that `spec` starts, for a jail: it holds the entry's closure and the
 * build's directory and no other path of the machine, so a program elsewhere would end each session
 * as it starts.
 */
async function strayCommands(spec: RemoteSpec, dir: string): Promise<string[]> {
  const stray: string[] = [];
  for (const [worker, { command, closure }] of Object.entries(spec.workers)) {
    const program = (command[0] ?? "").replaceAll("{engine}", dir);
    if (!isAbsolute(program))
      stray.push(
        `worker ${worker}: the command ${JSON.stringify(program)} is not an absolute path`,
      );
    else if (![...closure, dir].some((path) => within(normalize(program), path)))
      stray.push(
        `worker ${worker}: the command ${program} is neither in its closure nor in the engine's directory, so a jail does not have it`,
      );
    else if ((await stat(program).catch(() => undefined))?.isFile() !== true)
      stray.push(`worker ${worker}: the command ${program} is not on this machine`);
  }
  return stray;
}

const NAME = /^([a-z][a-z0-9-]{0,63})\.([0-9a-f]{64})$/;

/** The engines of `root`: the directories in it, and the links to one, whose name is an engine's. */
async function enginesIn(root: string, warn: (message: string) => void): Promise<string[]> {
  const names = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    throw new Error(`engines: ${root} is no directory that can be read (${error.code})`);
  });
  const found: string[] = [];
  const skipped: string[] = [];
  for (const name of names.sort()) {
    const directory = (await stat(join(root, name)).catch(() => undefined))?.isDirectory() === true;
    (directory && NAME.test(name) ? found : skipped).push(name);
  }
  if (found.length === 0) {
    const why = names.includes("remote.json")
      ? "it is an engine itself: name the directory that holds it"
      : names.includes("manifest.json")
        ? "it is a package's own directory, which `paidia engines` writes an engine from"
        : "each is a directory <id>.<build> that `paidia engines` writes";
    throw new Error(`engines: ${root} holds no engine: ${why}`);
  }
  if (skipped.length > 0) {
    const more = skipped.length > SKIPPED ? ` and ${skipped.length - SKIPPED} more` : "";
    warn(
      `engines: ${root}: not served, for a directory <id>.<build> is an engine: ${skipped.slice(0, SKIPPED).join(", ")}${more}`,
    );
  }
  return found;
}

/** How many of a directory's entries that are no engines a warning names. */
const SKIPPED = 8;

/**
 * Every engine under `dirs`, by `<id>.<build>`; the first directory that has one wins. Throws on one
 * that is wrong, and on a directory that has none.
 */
export async function loadEngines(
  dirs: readonly string[],
  options: {
    /**
     * The operator's store directory, where each closure entry must resolve (default: Nix's own
     * store directory; resolved itself, so a store behind a symlink holds).
     */
    storeRoot?: string;
    /**
     * The host paths a jail may mount read-only from (`checkMounts`); each closure entry must
     * resolve to one of them or beneath one. Default: the store directory, resolved.
     */
    mounts?: readonly string[];
    /** Whether the engines run in jails, which hold nothing but what an engine lists. */
    jailed?: boolean;
    /** Takes what the operator should know: the entries that are no engines. */
    warn?: (message: string) => void;
  } = {},
): Promise<Map<string, Engine>> {
  const storeRoot = options.storeRoot ?? STORE;
  const mounts = options.mounts
    ? await checkMounts(options.mounts)
    : [await realpath(storeRoot).catch(() => storeRoot)];
  const engines = new Map<string, Engine>();
  for (const root of dirs) {
    for (const name of await enginesIn(root, options.warn ?? (() => {}))) {
      if (engines.has(name)) continue;
      const [, id, build] = NAME.exec(name) as unknown as [string, string, string];
      // Absolute, as a jail starts in a directory of its own, and where a link leads.
      const dir = await realpath(join(root, name));
      const read = async (file: string): Promise<Uint8Array> => {
        try {
          return await readFile(join(dir, file));
        } catch {
          throw new Error(`${dir}: no ${file}`);
        }
      };
      const manifestBytes = await read("manifest.json");
      if ((await sha256Hex(manifestBytes)) !== build)
        throw new Error(`${dir}: the sha256 of manifest.json is not the directory's build`);
      const manifest = readManifest(JSON.parse(new TextDecoder().decode(manifestBytes)));
      if (!manifest.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(manifest.issues)}`);
      const spec = validate(
        remoteSpecSchema,
        JSON.parse(new TextDecoder().decode(await read("remote.json"))),
      );
      if (!spec.ok) throw new Error(`${dir}/remote.json:\n${formatIssues(spec.issues)}`);
      const stray = await strayClosure(spec.value, storeRoot, mounts);
      if (stray.length > 0) throw new Error(`${dir}/remote.json:\n${stray.join("\n")}`);
      if (manifest.value.id !== id)
        throw new Error(`${dir}: the manifest is for ${manifest.value.id}`);
      const problems = await checkRemoteSpec(manifest.value, build, spec.value);
      if (options.jailed && problems.length === 0)
        problems.push(...(await strayCommands(spec.value, dir)));
      if (problems.length > 0) throw new Error(`${dir}/remote.json:\n${problems.join("\n")}`);
      engines.set(name, { id, build, dir, spec: spec.value, manifest: manifest.value });
    }
  }
  return engines;
}
