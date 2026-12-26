// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The folders this program makes in the system's temporary directory, and what becomes of those of a
 * program that was killed (docs/plan.md D71). Each one's name says who made it: the boot, the PID
 * namespace, the process and when that process started. So a server that starts can prove the maker dead,
 * also where its number was given to another since, and take the folder away.
 *
 * It is no wall: it only tidies. What it cannot prove, it leaves: a folder of another user, of another
 * boot (which may be another machine that shares the directory) or namespace, of a process it cannot
 * read about, or named otherwise. Without `/proc`, folders say nothing and none is taken away.
 */
import { mkdtempSync, readFileSync, readlinkSync } from "node:fs";
import { lstat, opendir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** `jail`: the working directory of a plain process. `args`: a jail's arguments, until it starts. */
type Kind = "jail" | "args";

/** The boot and the PID namespace, within which a process's number and its start name it. */
interface Place {
  boot: string;
  space: string;
}

/** Undefined where the system does not say. */
function here(): Place | undefined {
  try {
    // A `/proc` of another namespace numbers processes otherwise.
    if (readlinkSync("/proc/self") !== String(process.pid)) return undefined;
    const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").slice(0, 8);
    const space = /\d+/.exec(readlinkSync("/proc/self/ns/pid"))?.[0];
    return /^[0-9a-f]{8}$/.test(boot) && space ? { boot, space } : undefined;
  } catch {
    return undefined;
  }
}

/** When the process `pid` started, in clock ticks since the boot; undefined where that cannot be read. */
function startOf(pid: number | "self"): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    // Field 22; the second, the command's name, may itself hold blanks and parentheses.
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  } catch {
    return undefined;
  }
}

/** Whether the process `pid` that started at `start` is gone for certain. */
function gone(pid: number, start: string): boolean {
  try {
    process.kill(pid, 0); // asks only: no signal is sent
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return true;
  }
  // The number is taken: by the same process, unless this one started at another time.
  const now = startOf(pid);
  return now !== undefined && now !== start;
}

/** Makes an empty folder of this process's own. */
export function scratchFolder(kind: Kind): string {
  const place = here();
  const start = startOf("self");
  const maker = place && start ? `${place.boot}-${place.space}-${process.pid}-${start}-` : "";
  return mkdtempSync(join(tmpdir(), `paidia-${kind}-${maker}`));
}

const NAME = /^paidia-(?:jail|args)-([0-9a-f]{8})-(\d+)-([1-9]\d*)-(\d+)-[A-Za-z0-9]{6}$/;

/** Takes away the folders of this user whose maker is proven gone. */
export async function clearDeadFolders(): Promise<void> {
  const place = here();
  const me = process.geteuid?.();
  if (!place || me === undefined) return;
  const parent = tmpdir();
  // Read in pieces: the directory is everybody's, and may hold millions of others' files.
  const entries = await opendir(parent, { bufferSize: 1024 }).catch(() => undefined);
  for await (const { name } of entries ?? []) {
    const [, boot, space, pid, start] = NAME.exec(name) ?? [];
    if (boot !== place.boot || space !== place.space || !start || !gone(Number(pid), start))
      continue;
    const path = join(parent, name);
    const found = await lstat(path).catch(() => undefined);
    if (!found?.isDirectory() || found.uid !== me) continue;
    await rm(path, { recursive: true, force: true }).catch(() => {});
  }
}
