// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the supervisor runs a worker in. A `Sandbox` starts one process per
 * session and gives its pipes; the supervisor owns the rest (framing,
 * limits, the socket). `bubblewrap` (./bubblewrap.ts) is the jail;
 * `unsafeProcess` is a plain child process, for tests and builds
 * (docs/plan.md D71).
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";

/** What a jail may use; the sandbox enforces what it can. */
export interface JailLimits {
  memoryMiB: number;
  cpuSeconds: number;
  wallSeconds: number;
  idleSeconds: number;
  /**
   * A jail busy this long with no frame sent is ended: it used more than half a CPU all along, or,
   * on a host with too few to go round, never stopped asking for one and used this much CPU time.
   */
  busySeconds: number;
  /** Processes and threads, each counted (`pids.max`); one more fails, and the jail is ended. */
  pids: number;
  /** The size of the worker's directory, and of the largest file; it counts as memory. */
  diskMiB: number;
}

/** One worker, ready to start: its spec with `{engine}` resolved. */
export interface JailSpec {
  command: string[];
  env: Record<string, string>;
  closure: string[];
  /** The build's directory. */
  engine: string;
}

export type Limit = "memory" | "cpu" | "processes" | "output" | "time" | "idle";

export interface JailExit {
  code: number | null;
  signal: string | null;
  /** Set when a limit the sandbox enforces ended the jail. */
  limit?: Limit;
}

export interface Jail {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  exited: Promise<JailExit>;
  usage(): Promise<{ cpuMs: number; memoryBytes: number }>;
  /** Whether a task of the jail runs or waits for a CPU now; a sandbox that cannot say leaves it out. */
  runnable?(): Promise<boolean>;
  /** Ends the process and everything it started; resolves when it is gone. */
  kill(): Promise<void>;
}

export interface Sandbox {
  name: string;
  /**
   * True for a sandbox that contains nothing: the supervisor then listens on
   * loopback only, needs a ticket secret and checks the `Host` header.
   */
  unsafe?: boolean;
  /**
   * Called once at the remote's start, before any jail: what the sandbox learns of the host
   * (bubblewrap: whether the kernel has Landlock). What the operator should know goes to `warn`.
   * Throws when the sandbox cannot run.
   */
  prepare?(warn: (message: string) => void): Promise<void>;
  spawn(spec: JailSpec, limits: JailLimits): Promise<Jail>;
}

/** The process groups of the plain processes that run. */
const groups = new Set<number>();
let ending = false;

/**
 * Counts a plain process's group among those that end with this process: at its `exit`, which
 * comes however it ends by itself, an error nobody caught included. Nothing else ends them, since
 * each is a group of its own. Returns what takes the group off the list.
 */
function endWithThisProcess(group: number): () => void {
  if (!ending) {
    ending = true;
    process.on("exit", () => {
      for (const each of groups) endGroup(each);
    });
  }
  groups.add(group);
  return () => groups.delete(group);
}

/** Ends a process and everything it started. */
function endGroup(group: number): void {
  try {
    process.kill(-group, "SIGKILL");
  } catch {
    // already gone
  }
}

/**
 * A plain child process in its own process group and an empty working
 * directory (`PAIDIA_WORK`), with a clean environment. It runs whatever
 * the worker runs, as the user that runs the supervisor, with the network:
 * never for a public listener. The supervisor refuses it beyond loopback,
 * without a ticket secret, and for a `Host` that is not a loopback name.
 * None outlives the supervisor, unless that is killed with a signal it cannot answer.
 */
export function unsafeProcess(): Sandbox {
  return {
    name: "unsafe-process",
    unsafe: true,
    async spawn(spec) {
      const [file, ...args] = spec.command;
      if (file === undefined) throw new Error("the worker has no command");
      const work = await mkdtemp(join(tmpdir(), "paidia-jail-"));
      let child: ChildProcess;
      let group: number;
      try {
        child = spawn(file, args, {
          cwd: work,
          env: { ...spec.env, PAIDIA_WORK: work },
          detached: true,
          stdio: ["pipe", "pipe", "pipe"],
        });
        group = await new Promise<number>((resolve, reject) => {
          child.once("spawn", () => {
            // Never 0: as a group that is this process's own.
            if (child.pid) resolve(child.pid);
            else reject(new Error("the worker has no process number"));
          });
          child.once("error", reject);
        });
      } catch (error) {
        await rm(work, { recursive: true, force: true });
        throw error;
      }
      const forget = endWithThisProcess(group);
      const exited = new Promise<JailExit>((resolve) => {
        child.once("close", (code, signal) => {
          forget();
          resolve({ code, signal });
        });
      });
      // A broken pipe is the process ending; `exited` says so.
      child.stdin?.on("error", () => {});
      const gone = exited.then(() => rm(work, { recursive: true, force: true }));
      return {
        stdin: child.stdin as Writable,
        stdout: child.stdout as Readable,
        stderr: child.stderr as Readable,
        exited,
        usage: async () => ({ cpuMs: 0, memoryBytes: 0 }),
        kill: async () => {
          endGroup(group);
          await gone;
        },
      };
    },
  };
}
