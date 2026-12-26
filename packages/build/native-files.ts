// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The directories that `worker exec` runs programs in (./native-exec.ts, docs/plan.md D248): one for
 * each run, new and empty, and gone after it.
 *
 * The programs are the reader's, run as the same user as the worker. So whatever is written, read or
 * removed here may meet what a program left: no link is followed and no pipe is waited for.
 */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { checkItem, type Item, MAX_IMAGE_DATA_LENGTH } from "../protocol/index.ts";

export interface Scratch {
  /** A new, empty directory whose name begins with `prefix`; its real path. */
  make(prefix: string): Promise<string>;
  /** Removes it, in the background: nobody waits for a program's thousand files. */
  remove(dir: string): void;
}

/** Writes a new file at `name`, a path in the directory `dir`, which has none there. */
export async function save(dir: string, name: string, text: string): Promise<void> {
  const path = resolve(dir, name);
  if (!path.startsWith(dir + sep)) throw new Error(`${name}: the name leaves the run's directory`);
  const above: string[] = [];
  for (let at = dirname(path); at !== dir; at = dirname(at)) above.unshift(at);
  for (const at of above)
    await mkdir(at).catch(async (error: unknown) => {
      if (!(await lstat(at)).isDirectory()) throw error;
    });
  // A new file only: never through a link, or into a pipe, that lies there already.
  await writeFile(path, text, { flag: "wx" });
}

/** The kinds of a picture, by the end of its file's name. */
export const PICTURES: Readonly<Record<string, string>> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
/** How many pictures a run shows. */
const MAX_PICTURES = 20;

/** Whether `name` is what `pattern` says, where a `*` stands for any characters. */
export function matches(pattern: string, name: string): boolean {
  const [first = "", ...parts] = pattern.split("*");
  const last = parts.pop();
  if (last === undefined) return name === first;
  if (!name.startsWith(first)) return false;
  let at = first.length;
  for (const part of parts) {
    const found = name.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return name.length - last.length >= at && name.endsWith(last);
}

/** The bytes of the regular file at `path`, or what is wrong with it, for a sentence. */
async function readPicture(path: string): Promise<Buffer | string> {
  // Neither through a link nor waiting at a pipe.
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = constants;
  const file = await open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK).catch(() => undefined);
  if (!file) return "it cannot be read, or is a link";
  try {
    if (!(await file.stat()).isFile()) return "it is no file";
    const chunks: Buffer[] = [];
    let length = 0;
    // Counted as it is read: a program that was left running may still write.
    while (length <= MAX_IMAGE_DATA_LENGTH) {
      const chunk = Buffer.alloc(256 * 1024);
      const { bytesRead } = await file.read(chunk, 0, chunk.length);
      if (bytesRead === 0) return Buffer.concat(chunks);
      chunks.push(chunk.subarray(0, bytesRead));
      length += bytesRead;
    }
    return "it is too large";
  } catch {
    return "it cannot be read";
  } finally {
    await file.close();
  }
}

/** The pictures of one run, of whose files none is shown twice, nor one that the worker wrote itself. */
export class Pictures {
  /** What each file held when it was written by the worker, or shown. */
  readonly #known = new Map<string, string>();
  #left = MAX_PICTURES;
  #room = MAX_IMAGE_DATA_LENGTH;

  /** The worker's own files: the code, and what is beside it. */
  constructor(files: readonly { name: string; text: string }[]) {
    for (const { name, text } of files) this.#known.set(normalize(name), digest(text));
  }

  /**
   * Hands `show` an item for each file of the directory `here` that one of `patterns` names, in the order of
   * their names, and a sentence for one that cannot be shown. `show` gives whether the run goes on.
   */
  async show(
    here: string,
    patterns: readonly string[],
    show: (item: Item) => boolean,
  ): Promise<void> {
    const say = (name: string, why: string) =>
      show({ kind: "text/plain", data: `${name} is not shown: ${why}\n` });
    // The program may have put a link in the place of its own directory.
    const all = (await lstat(here).catch(() => undefined))?.isDirectory()
      ? await readdir(here).catch(() => [])
      : [];
    for (const name of all.filter((n) => patterns.some((p) => matches(p, n))).sort()) {
      const bytes = await readPicture(join(here, name));
      if (typeof bytes !== "string") {
        const now = digest(bytes);
        if (this.#known.get(name) === now) continue;
        this.#known.set(name, now);
      }
      if (this.#left === 0) {
        show({ kind: "text/plain", data: `Only ${MAX_PICTURES} pictures of a run are shown.\n` });
        return;
      }
      this.#left--;
      const item = typeof bytes === "string" ? bytes : pictureOf(name, bytes);
      const length = typeof item === "string" ? 0 : JSON.stringify(item).length;
      if (length > this.#room) {
        if (!say(name, "the run's pictures are too large together")) return;
        continue;
      }
      this.#room -= length;
      if (!(typeof item === "string" ? say(name, item) : show(item))) return;
    }
  }
}

const digest = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("base64");

/** The item of a picture's file, or what is wrong with it. */
function pictureOf(name: string, bytes: Buffer): Item | string {
  // Not `extname`, for which `.svg` alone is a name without an end.
  const kind = PICTURES[name.slice(name.lastIndexOf("."))] as string;
  if (kind === "image/svg+xml") {
    const text = bytes.toString("utf8");
    return /<(?:\w+:)?svg[\s/>]/.test(text) ? { kind, data: text } : "it is no SVG";
  }
  const item = checkItem({ kind, data: { base64: bytes.toString("base64"), alt: name } });
  return typeof item === "string" ? `it is too large, or no ${kind} file` : item;
}

/** Lets the worker empty each directory below `dir`, which a program may have forbidden. */
async function unlock(dir: string): Promise<void> {
  if (!(await lstat(dir)).isDirectory()) return;
  await chmod(dir, 0o700);
  for (const entry of await readdir(dir, { withFileTypes: true }))
    if (entry.isDirectory()) await unlock(join(dir, entry.name));
}

/** Directories in `work`. What could not be removed is tried again before the next one is made. */
export function scratch(work: string): Scratch {
  const left = new Set<string>();
  const removing = new Map<string, Promise<void>>();
  const remove = (dir: string) => {
    const gone = async () => {
      const all = () => rm(dir, { recursive: true, force: true });
      try {
        await all().catch(() => unlock(dir).then(all));
        left.delete(dir);
      } catch {
        // A process that left its group may still write there.
        left.add(dir);
      }
      removing.delete(dir);
    };
    removing.set(dir, gone());
  };
  return {
    async make(prefix) {
      for (const dir of left) if (!removing.has(dir)) remove(dir);
      // They hold the disk that the next run needs.
      await Promise.all(removing.values());
      await mkdir(work, { recursive: true });
      // Real, as a tool that says where an error is may resolve its own path.
      return mkdtemp(join(await realpath(work), prefix));
    },
    remove,
  };
}
