// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the supervisor runs a worker in. A `Sandbox` starts one process per
 * session and gives its pipes; the supervisor owns the rest (framing,
 * limits, the socket). `bubblewrap` (./bubblewrap.ts) is the jail;
 * `unsafeProcess` is a plain child process, for tests and builds
 * (docs/plan.md D71).
 */
import { type ChildProcess, spawn, type SpawnOptions } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  getDefaultHighWaterMark,
  type Readable,
  setDefaultHighWaterMark,
  type Writable,
} from "node:stream";
import type { ServiceBudget } from "./limits.ts";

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
  /**
   * Ends the process and everything it started, and resolves when that is gone, whatever was read
   * of its output: nothing more comes from `stdout` and `stderr`. A sandbox that holds nothing
   * says what it cannot end.
   */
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
   * Called once at the remote's start, before it listens: what the sandbox learns of the host
   * (bubblewrap: whether the kernel has Landlock, and that a jail starts). What the operator should
   * know goes to `warn`. Throws, saying why, when the sandbox cannot run.
   */
  prepare?(warn: (message: string) => void): Promise<void>;
  /**
   * What its jails may use together, where it puts them somewhere with limits of its own
   * (bubblewrap: the cgroup that holds them). Without it, what the remote's own service may.
   */
  budget?(): Promise<ServiceBudget>;
  spawn(spec: JailSpec, limits: JailLimits): Promise<Jail>;
}

/** What a pipe that nobody reads on still takes in, in bytes. */
const PIPE_BYTES = 4096;

/**
 * Starts a program whose pipes stop reading soon after a caller pauses them. Node reads on until 64 KiB
 * wait, each piece an object of its own: some 30 MB for a program that writes single bytes. The pipes
 * that `spawn` makes take no option, only the default that holds while it makes them.
 */
export function startProgram(file: string, args: string[], options: SpawnOptions): ChildProcess {
  const usual = getDefaultHighWaterMark(false);
  setDefaultHighWaterMark(false, PIPE_BYTES);
  try {
    return spawn(file, args, options);
  } finally {
    setDefaultHighWaterMark(false, usual);
  }
}

/** How long a plain process has to end what it started, once asked, before it is killed. */
const END_MS = 1000;
const POLL_MS = 10;

/** A plain process that runs: its directory, and its process group, which bears its number. */
interface Plain {
  work: string;
  /** Undefined before it runs, and once it has ended: the system may give the number to another. */
  group: number | undefined;
}

/** The plain processes that run. */
const plain = new Set<Plain>();
let hooked = false;

/**
 * Counts a plain process among those that end with this process: at its `exit`, which comes
 * however it ends by itself, an error nobody caught included. Nothing else ends them, since each
 * is a group of its own.
 */
function endWithThisProcess(one: Plain): void {
  if (!hooked) {
    hooked = true;
    process.on("exit", endPlain);
  }
  plain.add(one);
}

/** Ends every plain process, and returns when that is done: an `exit` waits for nothing. */
function endPlain(): void {
  const all = [...plain];
  for (const { group } of all) signalGroup(group, "SIGTERM");
  const pause = new Int32Array(new SharedArrayBuffer(4));
  const until = Date.now() + END_MS;
  while (all.some(({ group }) => runs(group)) && Date.now() < until)
    Atomics.wait(pause, 0, 0, POLL_MS);
  for (const { group, work } of all) {
    signalGroup(group, "SIGKILL");
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // What a process that left its session still writes there stays.
    }
  }
}

/** Whether a process of this one still runs; one that has ended keeps its number until it is waited for. */
function runs(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  // Where nothing says so, it has its time.
  if (process.platform !== "linux") return true;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return !/^[ZX]/.test(stat.slice(stat.lastIndexOf(")") + 2));
  } catch {
    return false;
  }
}

/** Sends a signal to a process and to what it started in its own group. */
function signalGroup(group: number | undefined, signal: NodeJS.Signals): void {
  if (group === undefined) return;
  try {
    process.kill(-group, signal);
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
 *
 * It is asked to end first (SIGTERM), so that a worker which starts programs in groups of their
 * own (`paidia worker exec`) ends those, and killed with its group a second later. So nothing
 * outlives its session or the supervisor, but for what leaves the worker's session on purpose
 * (`setsid`) and what the worker does not end itself: only a jail holds that. Nor does it end
 * where the supervisor is killed with a signal it cannot answer.
 */
export function unsafeProcess(): Sandbox {
  return {
    name: "unsafe-process",
    unsafe: true,
    async spawn(spec) {
      const [file, ...args] = spec.command;
      if (file === undefined) throw new Error("the worker has no command");
      const one: Plain = { work: mkdtempSync(join(tmpdir(), "paidia-jail-")), group: undefined };
      endWithThisProcess(one);
      const { work } = one;
      const cleared = async () => {
        await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
        plain.delete(one);
      };
      let child: ChildProcess;
      try {
        child = startProgram(file, args, {
          cwd: work,
          env: { ...spec.env, PAIDIA_WORK: work },
          detached: true,
          stdio: ["pipe", "pipe", "pipe"],
        });
        // Never 0: as a group that is this process's own.
        one.group = child.pid || undefined;
        await once(child, "spawn");
      } catch (error) {
        await cleared();
        throw error;
      }
      const ended = new Promise<void>((resolve) => {
        child.once("exit", () => {
          // What is left of the group goes with it, now: the number may soon be another's.
          signalGroup(one.group, "SIGKILL");
          one.group = undefined;
          resolve();
        });
      });
      const exited = new Promise<JailExit>((resolve) => {
        child.once("close", (code, signal) => resolve({ code, signal }));
      });
      // A broken pipe is the process ending; `exited` says so.
      child.stdin?.on("error", () => {});
      const gone = ended.then(cleared);
      return {
        stdin: child.stdin as Writable,
        stdout: child.stdout as Readable,
        stderr: child.stderr as Readable,
        exited,
        usage: async () => ({ cpuMs: 0, memoryBytes: 0 }),
        kill: async () => {
          signalGroup(one.group, "SIGTERM");
          const late = setTimeout(() => signalGroup(one.group, "SIGKILL"), END_MS);
          await gone;
          clearTimeout(late);
          // Nobody reads on, and a process that left the group may hold the pipes open.
          child.stdout?.destroy();
          child.stderr?.destroy();
        },
      };
    },
  };
}
