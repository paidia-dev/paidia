/**
 * `files.json` of a built directory (docs/plan.md D217): every file that the build wrote, by its path, with
 * its SHA-256. `paidia verify` tells by it what is missing, changed or added since, and the next build into the
 * directory replaces what is listed there and refuses to touch anything else (`PLAYGROUNDS`,
 * `NPM_PACKAGE` and `PACK`, for `replaceOutput`).
 */
import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { SERVER_FILES } from "../headers/index.ts";
import { some } from "./count.ts";
import { besidePackage, type Form, objectIn } from "./output.ts";

/** The list's own name, at the directory's top. */
export const FILES = "files.json";

/** The header files that `paidia headers` may write into the directory later: `_headers` where it is the whole site. */
const HEADER_FILES: ReadonlySet<string> = new Set(["_headers", ...Object.values(SERVER_FILES)]);

/** What an operating system leaves in a directory that somebody looked at. */
const SYSTEM_FILE = /(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/;

/** The files under `dir`, by default those that are no link, as sorted paths with `/` in them. */
export async function filesIn(
  dir: string,
  counts: (entry: Dirent) => boolean = (entry) => entry.isFile(),
): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter(counts)
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

const hashOf = async (file: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");

/** Lists the files that `dir` holds: the last step of a build. */
export async function writeFiles(dir: string): Promise<void> {
  const listed: Record<string, string> = {};
  for (const path of await filesIn(dir))
    if (path !== FILES) listed[path] = await hashOf(join(dir, path));
  await writeFile(join(dir, FILES), `${JSON.stringify(listed, null, 1)}\n`);
}

/** What became of a directory since its build, each a list of paths. */
export interface Changes {
  /** The files that the build wrote, with their hashes. */
  written: ReadonlyMap<string, unknown>;
  missing: string[];
  changed: string[];
  /** The files, and links, that no build wrote. */
  added: string[];
  /** The header files in it that `paidia headers` wrote after the build; they are in no other list. */
  headers: string[];
}

/** The files that the build of `dir` wrote, with their hashes, by its `files.json`; undefined where it has none that can be read. */
export async function writtenIn(dir: string): Promise<Changes["written"] | undefined> {
  const listed = await objectIn(join(dir, FILES));
  return listed && new Map(Object.entries(listed));
}

/** Compares `dir` with its `files.json`; undefined where it has none that can be read. */
export async function changesSince(dir: string): Promise<Changes | undefined> {
  const written = await writtenIn(dir);
  if (written === undefined) return undefined;
  const changes: Changes = { written, missing: [], changed: [], added: [], headers: [] };
  for (const [path, hash] of written) {
    const found = await hashOf(join(dir, path)).catch(() => undefined);
    if (found === hash) continue;
    if (!HEADER_FILES.has(path)) changes[found === undefined ? "missing" : "changed"].push(path);
    else if (found !== undefined) changes.headers.push(path);
  }
  for (const path of await filesIn(dir, (entry) => !entry.isDirectory()))
    if (!written.has(path) && path !== FILES && !SYSTEM_FILE.test(path))
      changes[HEADER_FILES.has(path) ? "headers" : "added"].push(path);
  return changes;
}

/** Whether `dir` holds what `assembleSite` writes, since it lists its files. */
async function isPlaygrounds(dir: string): Promise<boolean> {
  const index = await objectIn(join(dir, "index.json"));
  return (
    typeof index?.["paidia"] === "number" &&
    Array.isArray(index["packages"]) &&
    (await objectIn(join(dir, FILES))) !== undefined
  );
}

/** What of `dir` is somebody's own: a file no build wrote, or one changed since. */
async function othersIn(dir: string): Promise<{ foreign: string[]; stay: string[] }> {
  const { added = [], changed = [], headers = [] } = (await changesSince(dir)) ?? {};
  const own = added.filter((path) => !besidePackage(path.split("/", 1)[0] ?? ""));
  return { foreign: [...own, ...changed.map((path) => `${path} (changed)`)], stay: headers };
}

/** A playgrounds directory (`assembleSite`). A header file that `paidia headers` wrote into it stays. */
export const PLAYGROUNDS: Form = Object.freeze({
  name: "playgrounds directory",
  wrote: isPlaygrounds,
  async others(out: string) {
    const { foreign, stay } = await othersIn(out);
    return { foreign: some(foreign), stay };
  },
});

/** The script of a pack's folder (`writePack`, D251). */
export const PACK_SCRIPT = "pack.js";

/** The folder of a pack: its list names the script, which no other build writes. */
export const PACK: Form = Object.freeze({
  name: "pack",
  wrote: async (out: string) => (await writtenIn(out))?.has(PACK_SCRIPT) ?? false,
  async others(out: string) {
    const { foreign, stay } = await othersIn(out);
    return { foreign: some([...foreign, ...stay]) };
  },
});

/** The npm package of a language (`writeLanguageNpm`): its `package.json` ships `cdn/` alone. */
export const NPM_PACKAGE: Form = Object.freeze({
  name: "npm package of a language",
  async wrote(out: string) {
    const files = (await objectIn(join(out, "package.json")))?.["files"];
    return (
      Array.isArray(files) &&
      files.length === 1 &&
      files[0] === "cdn" &&
      (await isPlaygrounds(join(out, "cdn")))
    );
  },
  async others(out: string, held: readonly string[]) {
    const { foreign, stay } = await othersIn(join(out, "cdn"));
    return {
      foreign: some([
        ...held.filter((name) => !["package.json", "README.md", "cdn"].includes(name)),
        ...[...foreign, ...stay].map((path) => `cdn/${path}`),
      ]),
    };
  },
});
