// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The jail: bubblewrap, a cgroup the supervisor owns, and a seccomp filter
 * (docs/plan.md D71, docs/remote.md).
 *
 * - Namespaces: `--unshare-all` (user, IPC, PID, network, UTS, cgroup), so the
 *   jail has an empty network namespace and sees only its own processes;
 *   `--disable-userns`, so that it cannot make another user namespace to
 *   rebuild its view; no capabilities; `--new-session`; `--die-with-parent`.
 * - Files: the root is a read-only tmpfs holding the worker's closure
 *   (read-only), the build's directory, a fresh `/proc` and `/dev`, and two
 *   tmpfs mounts, `/work` and `/tmp`, whose pages count against the memory
 *   limit. Nothing of the host's `/etc`, home, sockets or other store paths.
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
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { promisify } from "node:util";
import { JailCgroup, prepareCgroupRoot } from "./cgroup.ts";
import type { Jail, JailExit, JailLimits, JailSpec, Limit, Sandbox } from "./sandbox.ts";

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
  const binds = [...mounted(spec), ...(launcher === undefined ? [] : [launcher])].flatMap(
    (path) => ["--ro-bind", path, path],
  );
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
    "--die-with-parent",
    "--new-session",
    "--cap-drop",
    "ALL",
    "--clearenv",
    ...env,
    "--proc",
    "/proc",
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

export function bubblewrap(options: BubblewrapOptions): Sandbox {
  const { bwrap = "bwrap", prlimit = "prlimit", sh = "sh" } = options;
  let root: Promise<string> | undefined;
  const cgroupRoot = () => {
    root ??= prepareCgroupRoot(options.cgroupRoot);
    return root;
  };
  let launcher: Promise<string | undefined> | undefined;
  const prepare = (warn: (message: string) => void) => {
    launcher ??= landlockLauncher(options, warn);
    return launcher;
  };
  return {
    name: "bubblewrap",
    async prepare(warn) {
      await prepare(warn);
    },
    async spawn(spec: JailSpec, limits: JailLimits): Promise<Jail> {
      // The remote has prepared it; without one, the notice goes to the console.
      const landlock = await prepare((message) => console.warn(message));
      const id = randomBytes(8).toString("hex");
      const cgroup = await JailCgroup.create(await cgroupRoot(), id, {
        memoryBytes: limits.memoryMiB * MiB,
        pids: limits.pids,
        cpus: 1,
      });
      // The arguments go through a file: a closure has thousands of paths.
      const scratch = await mkdtemp(join(tmpdir(), "paidia-args-"));
      let seccompFd = -1;
      let argsFd = -1;
      let child: ChildProcess | undefined;
      let closed: Promise<[number | null, NodeJS.Signals | null]>;
      try {
        try {
          const argsPath = join(scratch, "args");
          await writeFile(argsPath, `${bubblewrapArgs(spec, limits, 3, landlock).join("\0")}\0`);
          argsFd = openSync(argsPath, "r");
          seccompFd = openSync(options.seccomp, "r");
          // The shell puts itself in the cgroup, then becomes prlimit, then bubblewrap:
          // every process of the jail is counted from its first instruction.
          const shell = spawn(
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
          // Heard at once: a jail that ends during the awaits below must still settle `exited`.
          closed = new Promise((resolve) => shell.once("close", (...status) => resolve(status)));
          await new Promise<void>((resolve, reject) => {
            shell.once("spawn", resolve);
            shell.once("error", reject);
          });
        } finally {
          if (seccompFd >= 0) closeSync(seccompFd);
          if (argsFd >= 0) closeSync(argsFd);
          await rm(scratch, { recursive: true, force: true });
        }
      } catch (error) {
        // A jail that did not start, or whose scratch would not go: nothing of it stays.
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
}
