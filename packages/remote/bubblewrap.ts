// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The jail: bubblewrap, a cgroup the supervisor owns, and a seccomp filter
 * (docs/plan.md D71, docs/remote.md).
 *
 * - Namespaces: `--unshare-all` (user, IPC, PID, network, UTS, cgroup), so the
 *   jail has an empty network namespace and sees only its own processes;
 *   `--disable-userns`, so that it cannot make another user namespace to
 *   rebuild its view; the host name `jail`; no capabilities; `--new-session`; `--die-with-parent`.
 * - Files: the root is a read-only tmpfs holding the worker's closure
 *   (read-only), the build's directory, a fresh `/proc` (without the kernel's
 *   command line) and `/dev`, and two tmpfs mounts, `/work` and `/tmp`, whose
 *   pages count against the memory limit. Nothing of the host's `/etc`, home, sockets or other store paths.
 * - Limits: the cgroup (memory, no swap, processes, one CPU), `prlimit` for
 *   file size and open files, and the tmpfs sizes (`/work` is `diskMiB`). A jail that hits the
 *   memory or process limit is ended and says so (`JailExit.limit`).
 * - seccomp: a filter file made by `./jail/seccomp-gen.c`.
 * - Landlock: the launcher (`./jail/landlock-exec.c`, D156), required like the
 *   filter, is the jail's first program. It gives itself a ruleset (read and
 *   execute under what the jail mounts, read and write only in `/work` and
 *   `/tmp`, no network, no signals or abstract sockets outside the jail), then
 *   loads the filter and becomes the command. On a kernel without Landlock the
 *   remote says so once at start, and bubblewrap loads the filter.
 *
 * A supervisor needs a delegated cgroup (`./cgroup.ts`) and unprivileged user
 * namespaces; `docs/remote.md` has the host's side.
 */
import { type ChildProcess, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { promisify } from "node:util";
import { JailCgroup, prepareCgroupRoot, serviceBudget } from "./cgroup.ts";
import {
  type Jail,
  type JailExit,
  type JailLimits,
  type JailSpec,
  type Limit,
  type Sandbox,
  startProgram,
} from "./sandbox.ts";
import { scratchFolder } from "./scratch.ts";

const MiB = 1024 * 1024;

export interface BubblewrapOptions {
  /** The seccomp filter, as bubblewrap's `--seccomp` reads it. */
  seccomp: string;
  /**
   * The Landlock launcher (`./jail/landlock-exec.c`, built static so that it needs nothing in a
   * jail). On a kernel without Landlock, jails run with namespaces, seccomp and cgroups alone,
   * and `prepare` says so.
   */
  landlock: string;
  /** Programs, by name or path: found on PATH when not absolute. */
  bwrap?: string;
  prlimit?: string;
  sh?: string;
  /**
   * The cgroup that jails' cgroups go in; default: the one this process was
   * delegated, divided on first use (`prepareCgroupRoot`).
   */
  cgroupRoot?: string;
}

/** The size of a jail's `/tmp`. */
const TMP_MIB = 16;
/** The files a process of a jail may hold open. */
const OPEN_FILES = 256;
/** How often a jail's cgroup is read for a limit it met. */
const POLL_MS = 500;

/** What a jail mounts read-only from the host: its closure and the build's directory. */
const mounted = (spec: JailSpec): string[] => [...new Set([...spec.closure, spec.engine])];

/**
 * bubblewrap's options, as `--args FD` reads them (NUL-separated). The command
 * is not among them: bubblewrap takes it from its own command line. With a
 * Landlock launcher, the launcher is mounted too and loads the filter itself
 * (`jailCommand`); without, bubblewrap loads it.
 */
export function bubblewrapArgs(
  spec: JailSpec,
  limits: Pick<JailLimits, "diskMiB">,
  seccompFd: number,
  launcher?: string,
): string[] {
  const paths = new Set([...mounted(spec), ...(launcher === undefined ? [] : [launcher])]);
  const binds = [...paths].flatMap((path) => ["--ro-bind", path, path]);
  const env = Object.entries({
    HOME: "/work",
    TMPDIR: "/tmp",
    ...spec.env,
    PAIDIA_WORK: "/work",
  }).flatMap(([key, value]) => ["--setenv", key, value]);
  const args = [
    "--unshare-all",
    "--unshare-user",
    "--disable-userns",
    // A new UTS namespace begins with the machine's name.
    "--hostname",
    "jail",
    "--die-with-parent",
    "--new-session",
    "--cap-drop",
    "ALL",
    "--clearenv",
    ...env,
    "--proc",
    "/proc",
    // The kernel's command line names the machine's disks and settings: reading it fails.
    "--ro-bind",
    "/dev/null",
    "/proc/cmdline",
    "--dev",
    "/dev",
    "--size",
    String(limits.diskMiB * MiB),
    "--tmpfs",
    "/work",
    "--size",
    String(TMP_MIB * MiB),
    "--tmpfs",
    "/tmp",
    // After the tmpfs mounts, so that a build kept under /tmp is not hidden by them.
    ...binds,
    // After every mount: the root and /dev are tmpfs mounts that a worker could write to.
    "--remount-ro",
    "/dev",
    "--remount-ro",
    "/",
    "--chdir",
    "/work",
    ...(launcher === undefined ? ["--seccomp", String(seccompFd)] : []),
  ];
  // The arguments travel NUL-separated: one with a NUL would end an option and begin another.
  if (args.some((a) => a.includes("\0"))) throw new Error("a jail argument holds a NUL");
  return args;
}

/**
 * The command bubblewrap runs: the worker's own, or with a Landlock launcher the launcher first,
 * with its rules (read and execute under each mount, read and write in the scratch, the devices,
 * `/proc` to read) and the filter's descriptor.
 */
export function jailCommand(spec: JailSpec, seccompFd: number, launcher?: string): string[] {
  if (launcher === undefined) return spec.command;
  return [
    launcher,
    "--seccomp",
    String(seccompFd),
    ...mounted(spec).flatMap((path) => ["--exec", path]),
    "--write",
    "/work",
    "--write",
    "/tmp",
    "--device",
    "/dev",
    "--read",
    "/proc",
    "--",
    ...spec.command,
  ];
}

/**
 * The launcher a jail starts with, or none on a kernel without Landlock: asks the launcher for
 * the kernel's ABI, and says once, through `warn`, when a jail runs without it. Throws when the
 * launcher does not run or fails (a host's own filter refusing Landlock's calls, say).
 */
async function landlockLauncher(
  options: BubblewrapOptions,
  warn: (message: string) => void,
): Promise<string | undefined> {
  let out: string;
  try {
    ({ stdout: out } = await promisify(execFile)(options.landlock, ["--abi"], { timeout: 5000 }));
  } catch (error) {
    throw new Error(
      `the Landlock launcher ${options.landlock} did not run: ${(error as Error).message}`,
    );
  }
  const abi = /^(\d+)\n?$/.exec(out)?.[1];
  if (abi === undefined)
    throw new Error(`the Landlock launcher ${options.landlock} printed no ABI version`);
  if (Number(abi) < 1) {
    warn(
      "Landlock is off: this kernel has none; jails run with namespaces, seccomp and cgroups alone",
    );
    return undefined;
  }
  return options.landlock;
}

/**
 * More `epoll` watches than fit in one MiB of a jail's memory. For each the kernel makes at least a
 * `struct epitem`, an object of 128 bytes on 64 bits (`eventpoll_epi` in `fs/eventpoll.c`), charged to
 * the jail with a pointer to its cgroup: 137 bytes, measured. Most files, a socket say, take a second
 * object; a file of `/proc/sys` takes none.
 */
const WATCHES_PER_MIB = MiB / 128;

/**
 * What to say when jails could use up the `epoll` watches that the kernel gives all processes of the
 * remote's user together (`most`); undefined where the service's memory ends first. Node aborts when
 * it gets no more, the remote's own process too (D239).
 */
export function watchesFault(most: number, memoryMiB: number): string | undefined {
  const needed = Math.ceil(memoryMiB * WATCHES_PER_MIB);
  if (!(most < needed)) return undefined;
  return `fs.epoll.max_user_watches is ${most}: the engines can use them all, and the remote then ends with every session; as root: sysctl -w fs.epoll.max_user_watches=${needed}`;
}

/** AppArmor's rule against the namespaces of a program without a profile, which Ubuntu turns on (24.04 and later). */
const USERNS_RULE = "kernel.apparmor_restrict_unprivileged_userns";

/**
 * What to say when the first jail did not start under AppArmor's rule (`rule` is its value, "1" where it is on).
 * Bubblewrap then says only that something was not permitted, and names no setting as it does for the kernel's own.
 * Undefined where it `said` anything else: lifting the rule, which is the whole machine's, would not help.
 */
export function namespacesFault(rule: string, said: string): string | undefined {
  if (rule.trim() !== "1" || !/^bwrap: .*(permission|not permitted)/im.test(said)) return undefined;
  return `${USERNS_RULE} is 1: AppArmor keeps bubblewrap from making a jail's namespaces; as root: sysctl -w ${USERNS_RULE}=0`;
}

/** What `make` gives, made once; one that fails is made again at the next call. */
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let made: Promise<T> | undefined;
  return () => {
    made ??= make().catch((error: unknown) => {
      made = undefined;
      throw error;
    });
    return made;
  };
}

/** What the first jail may use, and how long it may take. */
const TRIAL: JailLimits = {
  memoryMiB: 64,
  cpuSeconds: 30,
  wallSeconds: 30,
  idleSeconds: 30,
  busySeconds: 30,
  pids: 32,
  diskMiB: 1,
};

/**
 * Starts one jail as a session's, whose command ends at once (`landlock-exec --true`), so that a
 * host where none starts is known before a reader comes. Throws with what the jail said.
 */
async function tryJail(sandbox: Sandbox, launcher: string): Promise<void> {
  const jail = await sandbox.spawn(
    { command: [launcher, "--true"], env: {}, closure: [], engine: launcher },
    TRIAL,
  );
  let said = "";
  jail.stderr.on("data", (chunk) => (said = `${said}${chunk}`.slice(-1000)));
  jail.stdout.resume();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    void jail.kill().catch(() => {});
  }, TRIAL.wallSeconds * 1000);
  const { code, signal, limit } = await jail.exited;
  clearTimeout(timer);
  if (code === 0) return;
  const how = late
    ? `it had not ended after ${TRIAL.wallSeconds} s`
    : (limit ?? signal ?? `exit ${code}`);
  const rule = await readFile(`/proc/sys/${USERNS_RULE.replace(".", "/")}`, "utf8").catch(() => "");
  const why = [said.trim(), namespacesFault(rule, said)].filter(Boolean).join("\n");
  throw new Error(`no jail starts on this machine (${how})${why && `: ${why}`}`);
}

export function bubblewrap(options: BubblewrapOptions): Sandbox {
  const { bwrap = "bwrap", prlimit = "prlimit", sh = "sh" } = options;
  const cgroupRoot = once(() => prepareCgroupRoot(options.cgroupRoot));
  let warn: (message: string) => void = (message) => console.warn(message);
  const launcher = once(() => landlockLauncher(options, warn));
  const sandbox: Sandbox = {
    name: "bubblewrap",
    async prepare(notify) {
      warn = notify;
      await tryJail(sandbox, options.landlock);
      const most = await readFile("/proc/sys/fs/epoll/max_user_watches", "utf8").catch(() => "");
      const { memoryMiB } = await serviceBudget(options.cgroupRoot);
      const fault = watchesFault(Number.parseInt(most, 10), memoryMiB);
      if (fault !== undefined) warn(fault);
    },
    // The limits of the cgroup that was named, and of those above it; else of this process's own.
    budget: () => serviceBudget(options.cgroupRoot),
    async spawn(spec: JailSpec, limits: JailLimits): Promise<Jail> {
      const landlock = await launcher();
      const id = randomBytes(8).toString("hex");
      const cgroup = await JailCgroup.create(await cgroupRoot(), id, {
        memoryBytes: limits.memoryMiB * MiB,
        pids: limits.pids,
        cpus: 1,
      });
      let seccompFd = -1;
      let argsFd = -1;
      let child: ChildProcess | undefined;
      let closed: Promise<[number | null, NodeJS.Signals | null]>;
      try {
        try {
          // The arguments go through a file, for a closure has thousands of paths. It is gone before
          // the jail starts: only its descriptor is needed.
          const scratch = scratchFolder("args");
          try {
            const argsPath = join(scratch, "args");
            await writeFile(argsPath, `${bubblewrapArgs(spec, limits, 3, landlock).join("\0")}\0`);
            argsFd = openSync(argsPath, "r");
          } finally {
            await rm(scratch, { recursive: true, force: true });
          }
          seccompFd = openSync(options.seccomp, "r");
          // The shell puts itself in the cgroup, then becomes prlimit, then bubblewrap:
          // every process of the jail is counted from its first instruction.
          const shell = startProgram(
            sh,
            [
              "-c",
              'echo $$ > "$0/cgroup.procs" && exec "$@"',
              cgroup.dir,
              prlimit,
              `--fsize=${limits.diskMiB * MiB}`,
              `--nofile=${OPEN_FILES}`,
              "--core=0",
              "--",
              bwrap,
              "--args",
              "4",
              "--",
              ...jailCommand(spec, 3, landlock),
            ],
            {
              // fd 3 is the filter (bubblewrap's `--seccomp 3`, or the launcher's), fd 4 the arguments.
              stdio: ["pipe", "pipe", "pipe", seccompFd, argsFd],
              env: { PATH: process.env["PATH"] ?? "" },
            },
          );
          child = shell;
          // Heard at once, and nothing is waited for between the start and the caller's own listeners:
          // Node drops what a process that has ended wrote to a pipe that nobody reads.
          closed = new Promise((resolve) => shell.once("close", (...status) => resolve(status)));
          await new Promise<void>((resolve, reject) => {
            shell.once("spawn", resolve);
            shell.once("error", reject);
          });
        } finally {
          if (seccompFd >= 0) closeSync(seccompFd);
          if (argsFd >= 0) closeSync(argsFd);
        }
      } catch (error) {
        // A jail that did not start: nothing of it stays.
        child?.kill("SIGKILL");
        await cgroup.remove();
        throw error;
      }

      let hit: Limit | undefined;
      let ending: Promise<void> | undefined;
      /** Ends the jail whole and removes its cgroup, once. */
      const end = (): Promise<void> => {
        ending ??= cgroup.remove();
        return ending;
      };
      const check = async () => {
        if (hit !== undefined) return;
        if ((await cgroup.count("pids.events", "max")) > 0) hit = "processes";
        else if ((await cgroup.count("memory.events", "oom_kill")) > 0) hit = "memory";
        if (hit !== undefined) await cgroup.kill();
      };
      const watch = setInterval(() => void check().catch(() => {}), POLL_MS);
      watch.unref();

      const exited = closed.then(async ([code, signal]): Promise<JailExit> => {
        clearInterval(watch);
        // The reason is in the cgroup's counters, which `remove` deletes.
        await check().catch(() => {});
        await end().catch(() => {});
        return { code, signal, ...(hit === undefined ? {} : { limit: hit }) };
      });
      child.stdin?.on("error", () => {});
      return {
        stdin: child.stdin as Writable,
        stdout: child.stdout as Readable,
        stderr: child.stderr as Readable,
        exited,
        usage: () => cgroup.usage(),
        runnable: () => cgroup.runnable(),
        // Ends the jail whole, however far it got. A jail killed at once may still be
        // on its way into its cgroup (the shell writes `cgroup.procs` as its first act),
        // so one `cgroup.kill` could find the cgroup empty and miss it: the shell itself
        // is killed too, and `end` repeats the kill until the cgroup is empty and gone
        // (a shell that comes late finds no cgroup and exits). Its output ends here too: what
        // a caller held back in a pipe (`pause`) and never read would keep `close`, and so
        // `exited`, from coming.
        kill: async () => {
          child.kill("SIGKILL");
          child.stdout?.destroy();
          child.stderr?.destroy();
          await end();
          await exited;
        },
      };
    },
  };
  return sandbox;
}
