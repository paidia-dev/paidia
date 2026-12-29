/**
 * The directory a remote serves for a package (docs/plan.md D71,
 * docs/protocol.md §8.2): `<engines>/<id>.<build>/` holds the package's files
 * and a `remote.json` that says how each worker runs there. `build` is the
 * sha256 of the package's `manifest.json`.
 *
 * A worker with browser variants runs hosted: its command is `paidia
 * worker world` on the directory. A worker that declares `remote` in the
 * manifest brings its own entry, whose hash the manifest lists; `assemble`
 * and the loader both check it.
 */
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  checkRemoteSpec,
  formatIssues,
  manifestSchema,
  type RemoteSpec,
  type NativeEntry,
  nativeEntries,
  type RemoteWorker,
  remoteSpecSchema,
  sha256Hex,
  validate,
} from "../protocol/index.ts";
import { compactPackage } from "./compact.ts";
import { besidePackage, copy, refuseLinksOut, remove } from "./output.ts";

export interface EngineOptions {
  /** The argv that runs `paidia`: `[node, cli]`. A hosted worker's command starts with it. */
  hosted: string[];
  /** Store paths a hosted worker's jail may read (a later sandbox binds them). */
  closure?: string[];
  /** The entries of workers that declare `remote`, by worker id. */
  native?: Record<string, NativeEntry>;
  /** Take the package as a site has it that is built with `compact`: with another manifest, so another build. */
  compact?: boolean;
}

/**
 * Writes the engine of the package in `packageDir` under `enginesDir`; where, and its build. Throws, with
 * nothing changed, for a package with a link that leads out of it (`refuseLinksOut`).
 */
export async function writeEngine(
  packageDir: string,
  enginesDir: string,
  { compact, ...options }: EngineOptions,
): Promise<{ dir: string; id: string; build: string }> {
  if (compact) {
    const temporary = await mkdtemp(join(tmpdir(), "paidia-engine-"));
    try {
      await compactPackage(packageDir, join(temporary, "package"));
      return await writeEngine(join(temporary, "package"), enginesDir, options);
    } finally {
      await remove(temporary);
    }
  }
  // The jail of each of its sessions holds what is copied here.
  await refuseLinksOut(packageDir);
  const bytes = await readFile(join(packageDir, "manifest.json"));
  const manifest = validate(manifestSchema, JSON.parse(bytes.toString("utf8")));
  if (!manifest.ok)
    throw new Error(`${packageDir}/manifest.json:\n${formatIssues(manifest.issues)}`);
  const build = await sha256Hex(bytes);
  const { id } = manifest.value;
  const native = nativeEntries(options.native ?? {}, manifest.value.workers);
  const workers: Record<string, RemoteWorker> = {};
  for (const worker of manifest.value.workers) {
    if (worker.remote) {
      const entry = native[worker.id];
      if (!entry) throw new Error(`worker ${worker.id} declares remote: it needs an entry`);
      workers[worker.id] = entry;
    } else
      workers[worker.id] = {
        command: [...options.hosted, "worker", "world", "{engine}", worker.id],
        closure: options.closure ?? [],
      };
  }
  const spec: RemoteSpec = { remote: 1, id, build, workers };
  const checked = validate(remoteSpecSchema, spec);
  if (!checked.ok) throw new Error(`remote.json:\n${formatIssues(checked.issues)}`);
  const problems = await checkRemoteSpec(manifest.value, build, spec);
  if (problems.length > 0) throw new Error(`remote.json:\n${problems.join("\n")}`);
  const dir = join(enginesDir, `${id}.${build}`);
  await mkdir(enginesDir, { recursive: true });
  // Over an engine that is there, also one copied from a store nobody may write.
  await remove(dir);
  await copy(packageDir, dir, (source) => !besidePackage(relative(packageDir, source)));
  await writeFile(join(dir, "remote.json"), `${JSON.stringify(spec, null, 2)}\n`);
  return { dir, id, build };
}
