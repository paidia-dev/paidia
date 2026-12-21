// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The cgroups of jails (docs/plan.md D71). The supervisor owns a subtree of
 * the cgroup v2 hierarchy (systemd's `Delegate=yes`, or a scope made with
 * `systemd-run --user --scope -p Delegate=yes`) and makes one directory a
 * jail: its limits are files written before the first instruction, its
 * accounting is files read while it runs, and its end is `cgroup.kill`.
 *
 * cgroup v2 allows a cgroup to divide a controller among its children only
 * if it holds no process itself, so the supervisor lives in a leaf
 * (`supervisor`, which systemd makes with `DelegateSubgroup=`) beside the
 * jails.
 */
import { mkdir, readdir, readFile, rmdir, writeFile } from "node:fs/promises";
import { totalmem } from "node:os";
import { basename, dirname, join } from "node:path";

/**
 * The memory this service may use: the smaller of the host's and the
 * `memory.max` of its cgroup or the one above its leaf (`MemoryMax=` of the
 * unit). The default number of jails is this over a default jail's memory, and admission
 * keeps the memory the running jails apply for under that count times the default
 * (./admission.ts). An operator who sets `jails` or `defaults.memoryMiB` higher, or a single
 * jail asking above the whole of it, can take the sum over `MemoryMax`: the kernel then kills
 * by the unit's limit, not the jail's.
 */
export async function memoryBudget(): Promise<number> {
  let budget = totalmem();
  try {
    const own = await ownCgroup();
    for (const dir of [own, dirname(own)]) {
      const max = (await readFile(join(dir, "memory.max"), "utf8").catch(() => "max")).trim();
      if (max !== "max") budget = Math.min(budget, Number(max));
    }
  } catch {
    // no cgroup v2: the host's memory stands
  }
  return budget;
}

export const CGROUP_MOUNT = "/sys/fs/cgroup";

/**
 * The tasks this service may hold: the least `pids.max` of its cgroup (`own`, default this
 * process's) and every one above it up to the mount (`TasksMax=` of the unit and of its slices;
 * the limit is hierarchical), or `Infinity` for none. The jails' processes and threads count
 * there too, so `jails` times `caps.pids` and the supervisor's own must fit (`checkTasks`,
 * ./server.ts): a jail then meets its own limit, which ends it with `processes`, before the
 * service's, which would fail its process unexplained.
 */
export async function tasksBudget(own?: string, mount = CGROUP_MOUNT): Promise<number> {
  let budget = Infinity;
  try {
    for (
      let dir = own ?? (await ownCgroup(mount));
      dir.startsWith(`${mount}/`);
      dir = dirname(dir)
    ) {
      const max = (await readFile(join(dir, "pids.max"), "utf8").catch(() => "max")).trim();
      if (/^\d+$/.test(max)) budget = Math.min(budget, Number(max));
    }
  } catch {
    // no cgroup v2: no limit of the service's own
  }
  return budget;
}

/** The controllers a jail needs. */
const CONTROLLERS = ["memory", "pids", "cpu"] as const;
/** The leaf the supervisor itself lives in. */
export const SUPERVISOR_LEAF = "supervisor";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The directory of this process's cgroup. */
export async function ownCgroup(mount = CGROUP_MOUNT): Promise<string> {
  const line = (await readFile("/proc/self/cgroup", "utf8"))
    .split("\n")
    .find((l) => l.startsWith("0::"));
  if (line === undefined)
    throw new Error("this host has no cgroup v2 hierarchy (/proc/self/cgroup)");
  return join(mount, line.slice(3));
}

/**
 * The directory that jails' cgroups go in, ready: a delegated cgroup with no
 * process of its own and the controllers enabled below it. Given `root`, that
 * directory; else the one this process was delegated, made ready by moving the
 * supervisor into a leaf (unless it is in one already, as with
 * `DelegateSubgroup=supervisor`, when the parent is the root).
 * Throws, saying what is missing, when jails could not be limited.
 */
export async function prepareCgroupRoot(given?: string): Promise<string> {
  let root = given;
  if (root === undefined) {
    const own = await ownCgroup();
    if (basename(own) === SUPERVISOR_LEAF) root = dirname(own);
    else {
      root = own;
      const leaf = join(own, SUPERVISOR_LEAF);
      try {
        await mkdir(leaf, { recursive: true });
        await writeFile(join(leaf, "cgroup.procs"), `${process.pid}\n`);
      } catch (error) {
        throw new Error(
          `${own} is not a cgroup this process may divide (${errno(error)}): run the supervisor as a service with Delegate=yes, or under \`systemd-run --user --scope -p Delegate=yes\``,
        );
      }
    }
  }
  const available = (await readFile(join(root, "cgroup.controllers"), "utf8").catch(() => ""))
    .trim()
    .split(/\s+/);
  const missing = CONTROLLERS.filter((c) => !available.includes(c));
  if (missing.length > 0)
    throw new Error(
      `${root} does not offer the controllers ${missing.join(", ")} (Delegate= must name them, and the parent must enable them)`,
    );
  try {
    await writeFile(
      join(root, "cgroup.subtree_control"),
      CONTROLLERS.map((c) => `+${c}`).join(" "),
    );
  } catch (error) {
    throw new Error(
      `cannot enable ${CONTROLLERS.join(", ")} below ${root} (${errno(error)}): the cgroup holds a process, or is not delegated to this user`,
    );
  }
  // Jails of a supervisor that died: nobody owns them now.
  for (const name of await readdir(root)) {
    if (!name.startsWith("jail-")) continue;
    const stale = new JailCgroup(join(root, name));
    await stale.remove().catch(() => {});
  }
  return root;
}

const errno = (error: unknown): string =>
  (error as NodeJS.ErrnoException).code ?? (error instanceof Error ? error.message : String(error));

export interface CgroupLimits {
  memoryBytes: number;
  pids: number;
  /** CPUs' worth of time: 1 is one CPU (`cpu.max` `100000 100000`). */
  cpus: number;
}

/** One jail's cgroup. */
export class JailCgroup {
  readonly dir: string;
  #last = { cpuMs: 0, memoryBytes: 0 };
  #removed = false;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** Makes `<root>/jail-<id>` and writes its limits. No swap; the jail is killed whole on an OOM. */
  static async create(root: string, id: string, limits: CgroupLimits): Promise<JailCgroup> {
    const cgroup = new JailCgroup(join(root, `jail-${id}`));
    await mkdir(cgroup.dir);
    try {
      await cgroup.#write("memory.max", String(limits.memoryBytes));
      await cgroup.#write("memory.swap.max", "0");
      await cgroup.#write("memory.oom.group", "1");
      await cgroup.#write("pids.max", String(limits.pids));
      await cgroup.#write("cpu.max", `${Math.round(limits.cpus * 100_000)} 100000`);
    } catch (error) {
      await cgroup.remove();
      throw new Error(`cannot set the limits of a jail's cgroup (${errno(error)})`);
    }
    return cgroup;
  }

  #write(file: string, value: string): Promise<void> {
    return writeFile(join(this.dir, file), value);
  }

  async #read(file: string): Promise<string | undefined> {
    try {
      return await readFile(join(this.dir, file), "utf8");
    } catch {
      return undefined;
    }
  }

  /** The count of `key` in a flat-keyed file such as `memory.events`. */
  async count(file: "memory.events" | "pids.events", key: string): Promise<number> {
    const text = await this.#read(file);
    const match = text === undefined ? null : new RegExp(`^${key} (\\d+)$`, "m").exec(text);
    return match ? Number(match[1]) : 0;
  }

  /** CPU time and peak memory so far; the last values once the cgroup is gone. */
  async usage(): Promise<{ cpuMs: number; memoryBytes: number }> {
    const stat = await this.#read("cpu.stat");
    const cpu = stat === undefined ? null : /^usage_usec (\d+)$/m.exec(stat);
    const peak = (await this.#read("memory.peak")) ?? (await this.#read("memory.current"));
    if (cpu) this.#last.cpuMs = Number(cpu[1]) / 1000;
    if (peak !== undefined) this.#last.memoryBytes = Number(peak.trim());
    return { ...this.#last };
  }

  /** Whether a task of the jail runs, or waits for a CPU. */
  async runnable(): Promise<boolean> {
    for (const task of ((await this.#read("cgroup.threads")) ?? "").split("\n").filter(Boolean)) {
      const stat = await readFile(`/proc/${task}/stat`, "utf8").catch(() => "");
      // The state follows the command's name, which may itself hold a parenthesis.
      if (stat.startsWith(" R", stat.lastIndexOf(")") + 1)) return true;
    }
    return false;
  }

  /** Ends every process in the jail, and any it started. */
  async kill(): Promise<void> {
    try {
      await this.#write("cgroup.kill", "1");
    } catch {
      // Before Linux 5.14: signal each process, until none is left.
      for (let round = 0; round < 50; round++) {
        const pids = ((await this.#read("cgroup.procs")) ?? "").split("\n").filter(Boolean);
        if (pids.length === 0) return;
        for (const pid of pids) {
          try {
            process.kill(Number(pid), "SIGKILL");
          } catch {
            // gone
          }
        }
        await sleep(10);
      }
    }
  }

  /** Waits until the cgroup holds no process, then removes it; kills first. Idempotent. */
  async remove(): Promise<void> {
    if (this.#removed) return;
    await this.usage();
    for (let attempt = 0; attempt < 500; attempt++) {
      await this.kill();
      try {
        await rmdir(this.dir);
        this.#removed = true;
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT") {
          this.#removed = true;
          return;
        }
        // EBUSY: a process is still leaving.
        if (code !== "EBUSY") throw error;
        await sleep(10);
      }
    }
    throw new Error(`the cgroup ${this.dir} would not empty`);
  }
}
