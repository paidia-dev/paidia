/**
 * A package of a built directory as the conformance kit's host runs it
 * (docs/plan.md D68): a directory with the worker files at their own paths,
 * since a module worker imports its siblings by relative URL. The built
 * directory keeps them in `blobs/`, so this copies each from there beside a
 * copy of the package's other files, all writable (the directory may be in the
 * Nix store, whose files are read-only; a link would keep that).
 * The build of a site's pages uses it (./packages.ts).
 */
import { chmod, copyFile, cp, mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { blobName, formatIssues, manifestSchema, validate } from "../protocol/index.ts";
import { pieces } from "./stored-files.ts";

/** Fills `target` with the package at `path` of the directory `playgrounds`. */
export async function materialize(
  playgrounds: string,
  path: string,
  target: string,
): Promise<void> {
  const source = join(playgrounds, path);
  await cp(source, target, { recursive: true, dereference: true });
  await writable(target);
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(source, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${path}: ${formatIssues(result.issues)}`);
  for (const piece of pieces(result.value)) {
    const blob = join(playgrounds, "blobs", blobName(piece.hash, piece.file));
    const destination = join(target, piece.path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(blob, destination);
    await chmod(destination, 0o644);
  }
}

/** Makes a directory tree writable by its owner, so that it can be changed and removed. */
async function writable(dir: string): Promise<void> {
  await chmod(dir, 0o755);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await writable(path);
    else await chmod(path, 0o644);
  }
}
