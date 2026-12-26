// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The directories that `worker exec` runs programs in (./native-exec.ts, docs/plan.md D248): one for
 * each run, new and empty, and gone after it.
 *
 * The programs are the reader's, run as the same user as the worker. So whatever is written, read or
 * removed here may meet what a program left: no link is followed and no pipe is waited for.
 */
import { chmod, lstat, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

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
