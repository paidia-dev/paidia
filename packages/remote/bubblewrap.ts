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
 *   file size and open files, and the tmpfs sizes. A jail that hits the
 *   memory or process limit is ended and says so (`JailExit.limit`).
 * - seccomp: a filter file made by `./jail/seccomp-gen.c`.
 *
 * A supervisor needs a delegated cgroup (`./cgroup.ts`) and unprivileged user
 * namespaces; `docs/remote.md` has the host's side.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { JailCgroup, prepareCgroupRoot } from "./cgroup.ts";
import type { Jail, JailExit, JailLimits, JailSpec, Limit, Sandbox } from "./sandbox.ts";

const MiB = 1024 * 1024;

export interface BubblewrapOptions {
  /** The seccomp filter, as bubblewrap's `--seccomp` reads it. */
  seccomp: string;
  /** Programs, by name or path: found on PATH when not absolute. */
  bwrap?: string;
  prlimit?: string;
  sh?: string;
  /**
   * The cgroup that jails' cgroups go in; default: the one this process was
   * delegated, divided on first use (`prepareCgroupRoot`).
   */
  cgroupRoot?: string;
  /** Processes and threads in a jail (default 128). */
  pids?: number;
  /** `/work` and `/tmp`, in MiB (default 64 and 16). */
  workMiB?: number;
  tmpMiB?: number;
  /** The largest file a jail may write, in MiB (default 64), and its open files (256). */
  fileMiB?: number;
  openFiles?: number;
  /** How often a jail's cgroup is read for a limit (default 500 ms). */
  pollMs?: number;
}

/**
 * bubblewrap's options, as `--args FD` reads them (NUL-separated). The command
 * is not among them: bubblewrap takes it from its own command line.
 */
export function bubblewrapArgs(
  spec: JailSpec,
  options: Pick<BubblewrapOptions, "workMiB" | "tmpMiB">,
  seccompFd: number,
): string[] {
  const binds = [...new Set([...spec.closure, spec.engine])].flatMap((path) => [
    "--ro-bind",
    path,
    path,
  ]);
  const env = Object.entries({
    HOME: "/work",
    TMPDIR: "/tmp",
    ...spec.env,
    PLAYGROUND_WORK: "/work",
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
    String((options.workMiB ?? 64) * MiB),
    "--tmpfs",
    "/work",
    "--size",
    String((options.tmpMiB ?? 16) * MiB),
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
    "--seccomp",
    String(seccompFd),
  ];
  // The arguments travel NUL-separated: one with a NUL would end an option and begin another.
  if (args.some((a) => a.includes("\0"))) throw new Error("a jail argument holds a NUL");
  return args;
}

export function bubblewrap(options: BubblewrapOptions): Sandbox {
  const { bwrap = "bwrap", prlimit = "prlimit", sh = "sh" } = options;
  let root: Promise<string> | undefined;
  const cgroupRoot = () => {
    root ??= prepareCgroupRoot(options.cgroupRoot);
    return root;
  };
  return {
    name: "bubblewrap",
    async spawn(spec: JailSpec, limits: JailLimits): Promise<Jail> {
      const id = randomBytes(8).toString("hex");
      const cgroup = await JailCgroup.create(await cgroupRoot(), id, {
        memoryBytes: limits.memoryMiB * MiB,
        pids: options.pids ?? 128,
        cpus: 1,
      });
      // The arguments go through a file: a closure has thousands of paths.
      const scratch = await mkdtemp(join(tmpdir(), "paidia-args-"));
      let seccompFd = -1;
      let argsFd = -1;
      let child: ChildProcess;
      try {
        const argsPath = join(scratch, "args");
        await writeFile(argsPath, `${bubblewrapArgs(spec, options, 3).join("\0")}\0`);
        argsFd = openSync(argsPath, "r");
        seccompFd = openSync(options.seccomp, "r");
        // The shell puts itself in the cgroup, then becomes prlimit, then bubblewrap:
        // every process of the jail is counted from its first instruction.
        child = spawn(
          sh,
          [
            "-c",
            'echo $$ > "$0/cgroup.procs" && exec "$@"',
            cgroup.dir,
            prlimit,
            `--fsize=${(options.fileMiB ?? 64) * MiB}`,
            `--nofile=${options.openFiles ?? 256}`,
            "--core=0",
            "--",
            bwrap,
            "--args",
            "4",
            "--",
            ...spec.command,
          ],
          {
            // fd 3 is the filter, fd 4 the arguments (with `--seccomp 3`).
            stdio: ["pipe", "pipe", "pipe", seccompFd, argsFd],
            env: { PATH: process.env["PATH"] ?? "" },
          },
        );
        await new Promise<void>((resolve, reject) => {
          child.once("spawn", resolve);
          child.once("error", reject);
        });
      } catch (error) {
        await cgroup.remove();
        throw error;
      } finally {
        if (seccompFd >= 0) closeSync(seccompFd);
        if (argsFd >= 0) closeSync(argsFd);
        await rm(scratch, { recursive: true, force: true });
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
      const watch = setInterval(() => void check().catch(() => {}), options.pollMs ?? 500);
      watch.unref();

      const exited = new Promise<JailExit>((resolve) => {
        child.once("close", async (code, signal) => {
          clearInterval(watch);
          // The reason is in the cgroup's counters, which `remove` deletes.
          await check().catch(() => {});
          await end().catch(() => {});
          resolve({ code, signal, ...(hit === undefined ? {} : { limit: hit }) });
        });
      });
      child.stdin?.on("error", () => {});
      return {
        stdin: child.stdin as Writable,
        stdout: child.stdout as Readable,
        stderr: child.stderr as Readable,
        exited,
        usage: () => cgroup.usage(),
        // Ends the jail whole, however far it got. A jail killed at once may still be
        // on its way into its cgroup (the shell writes `cgroup.procs` as its first act),
        // so one `cgroup.kill` could find the cgroup empty and miss it: the shell itself
        // is killed too, and `end` repeats the kill until the cgroup is empty and gone
        // (a shell that comes late finds no cgroup and exits).
        kill: async () => {
          child.kill("SIGKILL");
          await end();
          await exited;
        },
      };
    },
  };
}
