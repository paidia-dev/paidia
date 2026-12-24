/**
 * What a command writes into a directory of its caller's: a copy that the next build can write over
 * (`copy`), and the directory of `paidia package`, replaced only where the command wrote what it
 * holds, and never a repository in it (`replaceOutput`, docs/plan.md D212).
 */
import { chmod, cp, lstat, mkdir, readdir, readFile, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { isPlainObject } from "../protocol/schema.ts";

/** Lets the owner write `path` and all that it holds; a link is left as it is. */
async function ownerWrites(path: string): Promise<void> {
  const entry = await lstat(path);
  if (entry.isSymbolicLink()) return;
  const needed = entry.isDirectory() ? 0o700 : 0o200;
  if ((entry.mode & needed) !== needed) await chmod(path, (entry.mode & 0o7777) | needed);
  if (entry.isDirectory())
    for (const name of await readdir(path)) await ownerWrites(join(path, name));
}

/**
 * Copies a file or a directory, a link as what it leads to. The owner can write the copy also where
 * the original is read-only, as a path of the Nix store is: a later build writes over it, and a
 * person can remove it.
 */
export async function copy(
  from: string,
  to: string,
  filter?: (source: string) => boolean,
): Promise<void> {
  await cp(from, to, { recursive: true, dereference: true, ...(filter ? { filter } : {}) });
  await ownerWrites(to);
}

/** Removes a file or a directory, also one whose directories nobody may write; none is no error. */
export async function remove(path: string): Promise<void> {
  if (!(await lstat(path).catch(() => undefined))) return;
  await ownerWrites(path);
  await rm(path, { recursive: true, force: true });
}

/** A path as the file system knows it, or as it will be: its nearest directory that exists, resolved. */
async function realOf(path: string): Promise<string> {
  const full = resolve(path);
  try {
    return await realpath(full);
  } catch {
    const parent = dirname(full);
    return parent === full ? full : join(await realOf(parent), basename(full));
  }
}

const within = (inner: string, outer: string) =>
  inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : `${outer}${sep}`);

/** What `file` holds as JSON, if it is an object. */
async function objectIn(file: string): Promise<Record<string, unknown> | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(file, "utf8"));
    return isPlainObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The directory inside `out` that a build writes into, until all of it is there. */
const BUILDING = ".paidia-package";

/** The repository of somebody who keeps what is built under version control. */
const REPOSITORY = ".git";

/**
 * Whether `name`, at the top of a directory that holds a package or its source, is no file of the
 * package: a repository, or what a build that was stopped left. A copy of the package leaves both
 * out, and a build into the directory keeps the repository.
 */
export const besidePackage = (name: string) => name === BUILDING || name === REPOSITORY;

/** What `paidia package` writes: a language package, or the npm package of one. */
export type Form = "package" | "npm";

/** What the npm form has at its top (`writeLanguageNpm`); a language package may have any file. */
const NPM_FILES: readonly string[] = ["package.json", "README.md", "cdn"];

/**
 * Why `paidia package` may not replace the files `held` of the directory `out`, or nothing if it
 * wrote them itself, in this form. A language package is known by its `manifest.json`, with no
 * `source.json` beside it; the name alone says too little, as a web app has a `manifest.json` too.
 * Every file beside it counts as the package's, which holds whatever its source held. An npm package
 * is known by its `package.json`, which ships `cdn/` alone, and a `cdn/index.json` that is a
 * playgrounds directory's; any other file beside them is somebody's.
 */
async function foreign(
  out: string,
  held: readonly string[],
  form: Form,
): Promise<string | undefined> {
  if (form === "package") {
    const manifest = held.includes("source.json")
      ? undefined
      : await objectIn(join(out, "manifest.json"));
    return typeof manifest?.["manifest"] === "number" &&
      typeof manifest["id"] === "string" &&
      Array.isArray(manifest["workers"])
      ? undefined
      : "is not empty, and holds no language package to replace";
  }
  const files = (await objectIn(join(out, "package.json")))?.["files"];
  const index = await objectIn(join(out, "cdn", "index.json"));
  if (
    !(Array.isArray(files) && files.length === 1 && files[0] === "cdn") ||
    typeof index?.["paidia"] !== "number" ||
    !Array.isArray(index["packages"])
  )
    return "is not empty, and holds no npm package of a language to replace";
  const other = held.find((name) => !NPM_FILES.includes(name));
  return other === undefined
    ? undefined
    : `holds ${other} beside an npm package, which this command did not write`;
}

/**
 * Makes `out` hold what `write` puts into the directory it is given, in place of what an earlier
 * build left. `write` works in a directory inside `out`, and what `out` held goes only once `write`
 * is through: a build that fails leaves the package that was there, and one that was stopped while
 * `write` ran leaves nothing the next would refuse. A repository in `out` stays. Throws, with
 * nothing changed, where `out` holds anything that `paidia package` did not write in this form
 * (`foreign`), or is a file, or where `from` is part of `out`, or holds it.
 */
export async function replaceOutput<T>(
  from: string,
  out: string,
  form: Form,
  write: (dir: string) => Promise<T>,
): Promise<T> {
  const [source, target] = [await realOf(from), await realOf(out)];
  if (within(source, target) || within(target, source))
    throw new Error(`${out} and ${from} are one directory, or one is inside the other`);
  const held: string[] | undefined = await readdir(out).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    if (error.code === "ENOTDIR") throw new Error(`${out} is a file: name a directory`);
    throw error;
  });
  const old = (held ?? []).filter((name) => !besidePackage(name));
  const reason = old.length > 0 ? await foreign(out, old, form) : undefined;
  if (reason !== undefined) throw new Error(`${out} ${reason}: name another directory`);
  const building = join(out, BUILDING);
  await remove(building);
  await mkdir(building, { recursive: true });
  let result: T;
  try {
    result = await write(building);
  } catch (error) {
    await remove(held ? building : out);
    throw error;
  }
  for (const name of old) await remove(join(out, name));
  for (const name of await readdir(building))
    if (!besidePackage(name)) await rename(join(building, name), join(out, name));
  await remove(building);
  return result;
}
