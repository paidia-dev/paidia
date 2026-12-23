/**
 * `fixed-names.txt` of a built directory (docs/plan.md D68): the files whose name stays when their
 * content changes. A deploy copies every other file first, so that no visitor gets an `index.json`
 * or a `define.js` that names a file the host does not have yet (docs/hosts.md, "Deploying"). The
 * header files of nginx, Caddy and Apache are always in it, since `paidia headers` may write them later.
 *
 * Each line is a path from the directory with a `/` before it (`/index.json`), as
 * `rsync --exclude-from` reads a list.
 */
import { readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { SERVER_FILES } from "../headers/index.ts";

const FILE = "fixed-names.txt";

/**
 * A path whose content decides its name: a blob, a frame document, a file of a package's directory,
 * a chunk of the elements (`<name>-<hash>.js`, packages/element/build.ts).
 */
const HASHED = /^(?:(?:blobs|frame|packages)\/|element\/.*-[\w-]{8}\.js(?:\.(?:br|gz))?$)/;

/** Whether the file at this path of a built directory keeps its name when its content changes. */
export const hasFixedName = (path: string): boolean => !HASHED.test(path);

/** Writes the list for the files that `dir` holds, itself among them, and for `SERVER_FILES`. */
export async function writeFixedNames(dir: string): Promise<void> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"));
  const fixed = [...new Set([...names, FILE, ...Object.values(SERVER_FILES)])]
    .filter(hasFixedName)
    .sort();
  await writeFile(join(dir, FILE), fixed.map((name) => `/${name}\n`).join(""));
}
