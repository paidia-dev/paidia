// SPDX-License-Identifier: AGPL-3.0-or-later
// A jail's start, on a fake cgroup root, with the removal of the arguments' scratch directory
// held back or failing: a jail that ends meanwhile is still heard, and a start that fails after
// the shell runs leaves no process and no cgroup. And its end, with output that nobody read. Its
// own file: `node:fs/promises` is mocked.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { bubblewrap } from "./bubblewrap.ts";
import type { JailLimits } from "./sandbox.ts";

const scratch = vi.hoisted(() => ({ removal: (): Promise<void> => Promise.resolve() }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...real,
    // The scratch directory of a jail's arguments: its removal waits on the test.
    rm: async (path: string, options?: Parameters<typeof real.rm>[1]) => {
      if (path.includes("paidia-args-")) await scratch.removal();
      return real.rm(path, options);
    },
    // A cgroup's rmdir takes its interface files with it, as cgroupfs does.
    rmdir: (path: string) =>
      path.includes("/jail-") ? real.rm(path, { recursive: true }) : real.rmdir(path),
  };
});

const limits: JailLimits = {
  memoryMiB: 128,
  cpuSeconds: 60,
  wallSeconds: 60,
  idleSeconds: 60,
  busySeconds: 60,
  diskMiB: 64,
  pids: 8,
};

/** A sandbox on a fake cgroup root whose jail shell runs `body(dir)` (`$3` is its cgroup). */
const fake = (body: (dir: string) => string) => {
  const dir = mkdtempSync(join(tmpdir(), "jail-start-"));
  const root = join(dir, "root");
  mkdirSync(root);
  writeFileSync(join(root, "cgroup.controllers"), "cpu memory pids\n");
  const program = (name: string, text: string) => {
    const file = join(dir, name);
    writeFileSync(file, `#!/bin/sh\n${text}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const box = bubblewrap({
    seccomp: program("filter", ""),
    landlock: program("landlock", "echo 0"),
    cgroupRoot: root,
    sh: program("sh", body(dir)),
  });
  const spawn = () =>
    box.spawn({ command: ["/bin/true"], env: {}, closure: [], engine: dir }, limits);
  const jails = () => readdirSync(root).filter((f) => f.startsWith("jail-"));
  return { dir, spawn, jails };
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("a jail's start", () => {
  it("hears a jail that ends before the start is done", async () => {
    const { spawn, jails } = fake(() => "exit 0");
    scratch.removal = () => new Promise((resolve) => setTimeout(resolve, 50));
    try {
      const jail = await spawn();
      expect((await jail.exited).code).toBe(0);
      expect(jails()).toEqual([]);
    } finally {
      scratch.removal = () => Promise.resolve();
    }
  });

  it("ends the shell and removes the cgroup when the start fails after the shell runs", async () => {
    // The shell says it runs, then waits to be killed.
    const { dir, spawn, jails } = fake((d) => `echo $$ > ${d}/shell.pid\nexec sleep 60`);
    const pidFile = join(dir, "shell.pid");
    scratch.removal = async () => {
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true));
      throw new Error("the scratch would not go");
    };
    try {
      await expect(spawn()).rejects.toThrow("the scratch would not go");
      const pid = Number(readFileSync(pidFile, "utf8"));
      await vi.waitFor(() => expect(alive(pid)).toBe(false));
      expect(jails()).toEqual([]);
    } finally {
      scratch.removal = () => Promise.resolve();
    }
  });
});

describe("a jail's end", () => {
  it("comes for a jail whose output was held back after it had exited", async () => {
    // Node reads two of the three pieces ahead. The third waits in the pipe, which holds it, so the
    // shell can exit; in small pieces it might not, since the pipe counts each as more than its bytes.
    const { dir, spawn, jails } = fake(
      (d) => `echo $$ > ${d}/pid; dd if=/dev/zero bs=65536 count=3; exit 0`,
    );
    const jail = await spawn();
    jail.stdout.on("data", () => jail.stdout.pause());
    // Node reads on by itself when a process exits, so the pause that lasts is one after the exit.
    await vi.waitFor(
      () => {
        const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
        expect(() => process.kill(pid, 0)).toThrow("ESRCH");
        expect(jail.stdout.isPaused()).toBe(true);
      },
      { timeout: 10_000 },
    );
    await jail.kill();
    expect((await jail.exited).code).toBe(0);
    expect(jails()).toEqual([]);
  }, 15_000);
});
