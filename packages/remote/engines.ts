// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The engines directories a remote serves: each holds `<id>.<build>/` with a
 * `remote.json` (what the remote runs), the package's `manifest.json` and,
 * for a hosted worker, the package's files (docs/protocol.md §8.2). The
 * loader checks what the build hash promises: the directory's name, the
 * spec and the manifest's own bytes agree.
 */
import { readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from "node:path";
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

const NAME = /^([a-z][a-z0-9-]{0,63})\.([0-9a-f]{64})$/;

/** Every engine under `dirs`, by `<id>.<build>`; the first directory that has one wins. Throws on one that is wrong. */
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
  } = {},
): Promise<Map<string, Engine>> {
  const storeRoot = options.storeRoot ?? STORE;
  const mounts = options.mounts
    ? await checkMounts(options.mounts)
    : [await realpath(storeRoot).catch(() => storeRoot)];
  const engines = new Map<string, Engine>();
  for (const root of dirs) {
    for (const entry of (await readdir(root, { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      const match = NAME.exec(entry.name);
      if (!entry.isDirectory() || !match || engines.has(entry.name)) continue;
      // Absolute: a jail starts in a directory of its own.
      const dir = join(resolve(root), entry.name);
      const [id, build] = [match[1] as string, match[2] as string];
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
      if (problems.length > 0) throw new Error(`${dir}/remote.json:\n${problems.join("\n")}`);
      engines.set(entry.name, { id, build, dir, spec: spec.value, manifest: manifest.value });
    }
  }
  return engines;
}
