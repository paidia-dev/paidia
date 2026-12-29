// SPDX-License-Identifier: AGPL-3.0-or-later
// The jail on a host that has what it needs: bubblewrap, user namespaces and a delegated cgroup that
// holds no other process. In the dev shell, with `bwrap` on the path:
//   systemd-run --user --pipe --wait -d -p Delegate=yes -p DelegateSubgroup=supervisor \
//     -E PATH -E PAIDIA_SECCOMP=<file> -E PAIDIA_LANDLOCK=<launcher> \
//     vitest run packages/remote/bubblewrap.test.ts
// (the filter and the launcher are `packages.remote-seccomp` and `remote-landlock`). Elsewhere they are
// skipped; `checks.remote-vm` runs the same jail, and the escape list, on a NixOS machine in every
// `check`.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { encodeFrame, FrameDecoder } from "../protocol/index.ts";
import {
  bubblewrap,
  bubblewrapArgs,
  jailCommand,
  namespacesFault,
  watchesFault,
} from "./bubblewrap.ts";
import { serviceBudget } from "./cgroup.ts";
import { listenOptions } from "./configure.ts";
import type { Jail, JailLimits } from "./sandbox.ts";

const seccomp = process.env["PAIDIA_SECCOMP"];
const landlock = process.env["PAIDIA_LANDLOCK"];
const limits: JailLimits = {
  memoryMiB: 128,
  cpuSeconds: 60,
  wallSeconds: 60,
  idleSeconds: 60,
  busySeconds: 60,
  diskMiB: 64,
  pids: 128,
};

describe("bubblewrapArgs", () => {
  it("binds the closure and the build read-only, drops capabilities, loads the filter", () => {
    const args = bubblewrapArgs(
      {
        command: ["/s/node", "a.js"],
        env: { A: "1" },
        closure: ["/s/node", "/s/lib"],
        engine: "/s/e",
      },
      limits,
      3,
    );
    expect(args).toContain("--unshare-all");
    expect(args).toContain("--disable-userns");
    expect(args.join(" ")).toContain("--ro-bind /s/e /s/e");
    expect(args.join(" ")).toContain("--ro-bind /s/lib /s/lib");
    expect(args.join(" ")).toContain("--setenv A 1");
    // The root is made read-only after the last mount.
    expect(args.indexOf("--remount-ro")).toBeGreaterThan(args.lastIndexOf("--tmpfs"));
    expect(args.slice(-2)).toEqual(["--seccomp", "3"]);
  });

  it("refuses an argument with a NUL: it would end one option and start another", () => {
    const spec = { command: ["x"], env: {}, closure: [], engine: "/e" };
    const args = (over: object) => () => bubblewrapArgs({ ...spec, ...over }, limits, 3);
    expect(args({ env: { A: "1\0--share-net" } })).toThrow(/NUL/);
    expect(args({ closure: ["/s/a\0/\0/host"] })).toThrow(/NUL/);
    expect(args({})).not.toThrow();
  });

  it("never lets a worker's environment replace the work directory", () => {
    const args = bubblewrapArgs(
      { command: ["x"], env: { PAIDIA_WORK: "/evil" }, closure: [], engine: "/e" },
      limits,
      3,
    );
    expect(args.join(" ")).toContain("--setenv PAIDIA_WORK /work");
    expect(args.join(" ")).not.toContain("/evil");
  });
});

describe("Landlock", () => {
  const spec = {
    command: ["/s/node", "a.js"],
    env: {},
    closure: ["/s/node", "/s/lib"],
    engine: "/s/e",
  };

  it("starts the launcher first, with a rule for each mount and the scratch, and the filter's descriptor", () => {
    expect(jailCommand(spec, 3)).toEqual(spec.command);
    expect(jailCommand(spec, 3, "/l/landlock-exec")).toEqual([
      "/l/landlock-exec",
      "--seccomp",
      "3",
      "--exec",
      "/s/node",
      "--exec",
      "/s/lib",
      "--exec",
      "/s/e",
      "--write",
      "/work",
      "--write",
      "/tmp",
      "--device",
      "/dev",
      "--read",
      "/proc",
      "--",
      "/s/node",
      "a.js",
    ]);
    // The launcher is mounted and loads the filter; bubblewrap does not.
    const args = bubblewrapArgs(spec, limits, 3, "/l/landlock-exec");
    expect(args.join(" ")).toContain("--ro-bind /l/landlock-exec /l/landlock-exec");
    expect(args).not.toContain("--seccomp");
  });

  it("is required, says once at start when the kernel has none, and fails a launcher or a jail that does not run", async () => {
    const saved = process.env["PAIDIA_LANDLOCK"];
    delete process.env["PAIDIA_LANDLOCK"];
    try {
      await expect(
        listenOptions({ engines: ["e"], tickets: "off", seccomp: "/f" }),
      ).rejects.toThrow("jail bubblewrap needs the Landlock launcher: landlock, --landlock <file>");
    } finally {
      if (saved !== undefined) process.env["PAIDIA_LANDLOCK"] = saved;
    }
    const dir = mkdtempSync(join(tmpdir(), "landlock-"));
    const launcher = (name: string, body: string) => {
      const file = join(dir, name);
      writeFileSync(file, `#!/bin/sh\n${body}\n`);
      chmodSync(file, 0o755);
      return file;
    };
    // A cgroup root as a delegated one looks; nothing in it is the kernel's.
    const cgroupRoot = join(dir, "root");
    mkdirSync(cgroupRoot);
    writeFileSync(join(cgroupRoot, "cgroup.controllers"), "cpu memory pids\n");
    const notices = async (landlock: string, sh = launcher("sh", "exit 0")) => {
      const warn = vi.fn();
      const box = bubblewrap({ seccomp: sh, landlock, cgroupRoot, sh });
      await box.prepare?.(warn);
      await box.prepare?.(warn);
      // This machine's own settings may be worth a word too.
      const said = warn.mock.calls.map(([message]) => message as string);
      return said.filter((message) => message.startsWith("Landlock"));
    };
    expect(await notices(launcher("none", "echo 0"))).toEqual([
      "Landlock is off: this kernel has none; jails run with namespaces, seccomp and cgroups alone",
    ]);
    expect(await notices(launcher("six", "echo 6"))).toEqual([]);
    await expect(notices(join(dir, "missing"))).rejects.toThrow(/did not run/);
    // The launcher's answer when a host's filter refuses Landlock's calls: the start stops.
    await expect(
      notices(
        launcher(
          "refused",
          "echo 'landlock_create_ruleset: Operation not permitted' >&2; exit 126",
        ),
      ),
    ).rejects.toThrow(/did not run: .*Operation not permitted/s);
    await expect(notices(launcher("words", "echo yes"))).rejects.toThrow(/printed no ABI version/);
    // The first jail is a real one: what it says is why the remote does not start.
    const refused = launcher(
      "no-userns",
      "echo 'bwrap: No permissions to create a new namespace' >&2; exit 1",
    );
    await expect(notices(launcher("nine", "echo 9"), refused)).rejects.toThrow(
      "no jail starts on this machine (exit 1): bwrap: No permissions to create a new namespace",
    );
  });
});

describe("the jail's cgroup", () => {
  it("gets the jail's process count as pids.max before the jail's first instruction", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cgroup-"));
    // A cgroup root as a delegated one looks; nothing in it is the kernel's.
    const root = join(dir, "root");
    mkdirSync(root);
    writeFileSync(join(root, "cgroup.controllers"), "cpu memory pids\n");
    const program = (name: string, body: string) => {
      const file = join(dir, name);
      writeFileSync(file, `#!/bin/sh\n${body}\n`);
      chmodSync(file, 0o755);
      return file;
    };
    const seen = join(dir, "pids.max");
    const box = bubblewrap({
      seccomp: program("filter", ""),
      landlock: program("landlock", "echo 0"),
      cgroupRoot: root,
      // The shell that starts a jail is given its cgroup (`sh -c <script> <cgroup> …`): this one
      // keeps the limit it finds there, and starts nothing.
      sh: program("sh", `cp "$3/pids.max" ${seen}`),
    });
    const jail = await box.spawn(
      { command: ["/bin/true"], env: {}, closure: [], engine: dir },
      { ...limits, pids: 77 },
    );
    await jail.exited;
    expect(readFileSync(seen, "utf8")).toBe("77");
  });
});

describe("what the service may use", () => {
  it("is the least memory.max and pids.max of its cgroup and every one above it", async () => {
    const mount = mkdtempSync(join(tmpdir(), "cgroups-"));
    const unit = join(mount, "system.slice", "remote.service");
    const own = join(unit, "supervisor");
    mkdirSync(own, { recursive: true });
    const machine = totalmem() / 2 ** 20;
    expect(await serviceBudget(own, mount)).toEqual({ memoryMiB: machine, tasks: Infinity });
    writeFileSync(join(own, "pids.max"), "max\n");
    writeFileSync(join(unit, "pids.max"), "8192\n");
    writeFileSync(join(unit, "memory.max"), `${2 ** 30}\n`);
    writeFileSync(join(mount, "system.slice", "pids.max"), "500\n");
    writeFileSync(join(mount, "system.slice", "memory.max"), `${2 ** 29}\n`);
    expect(await serviceBudget(own, mount)).toEqual({ memoryMiB: 512, tasks: 500 });
  });
});

describe("the epoll watches of the remote's user", () => {
  it("are enough where the jails' memory ends first, and the start says how many that is", () => {
    // What the kernel gives a machine of 2 GiB by itself.
    expect(watchesFault(439_830, 2048)).toMatch(
      /max_user_watches is 439830: .*sysctl -w fs\.epoll\.max_user_watches=16777216$/,
    );
    expect(watchesFault(16_777_216, 2048)).toBeUndefined();
    // A kernel that names no number.
    expect(watchesFault(Number.NaN, 2048)).toBeUndefined();
  });
});

describe("a jail that did not start under AppArmor's rule", () => {
  it("names the rule and how to lift it, only where the rule is on and bubblewrap is what failed", () => {
    const said = "bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted\n";
    expect(namespacesFault("1\n", said)).toMatch(
      /^kernel\.apparmor_restrict_unprivileged_userns is 1: .*sysctl -w kernel\.apparmor_restrict_unprivileged_userns=0$/,
    );
    expect(namespacesFault("0\n", said)).toBeUndefined();
    // A kernel without the rule, and failures that have nothing to do with it.
    expect(namespacesFault("", said)).toBeUndefined();
    for (const other of ["landlock-exec: Permission denied", "bwrap: execvp /x: No such file", ""])
      expect(namespacesFault("1\n", other)).toBeUndefined();
  });
});

describe.skipIf(!seccomp || !landlock)("the launcher", () => {
  it("reports a refused Landlock call instead of an ABI of 0", () => {
    // Under the jail's own filter, which refuses the Landlock calls with EPERM.
    const filter = openSync(seccomp as string, "r");
    try {
      const run = spawnSync(
        landlock as string,
        ["--seccomp", "3", "--exec", "/nix/store", "--", landlock as string, "--abi"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe", filter] },
      );
      expect(run.status).toBe(126);
      expect(run.stdout).toBe("");
      expect(run.stderr).toContain("landlock_create_ruleset: Operation not permitted");
    } finally {
      closeSync(filter);
    }
  });
});

describe.skipIf(!seccomp || !landlock || !existsSync("/sys/fs/cgroup"))("the jail", () => {
  const node = process.execPath;
  // The suite's body runs even when it is skipped: ask only where it will be used.
  const closure = seccomp
    ? execFileSync("nix-store", ["-qR", node], { encoding: "utf8" }).split("\n").filter(Boolean)
    : [];
  const sandbox = bubblewrap({
    seccomp: seccomp as string,
    landlock: landlock as string,
  });
  // The kernel's Landlock ABI, as the launcher reads it (0: none).
  const abi = landlock ? Number(execFileSync(landlock, ["--abi"], { encoding: "utf8" })) : 0;

  const start = async (
    script: string,
    jailLimits: Partial<JailLimits> = {},
    box = sandbox,
  ): Promise<Jail> => {
    const engine = mkdtempSync(join(tmpdir(), "jail-test-"));
    writeFileSync(join(engine, "w.js"), script);
    return box.spawn(
      {
        command: [node, join(engine, "w.js")],
        env: {},
        closure: [...closure, engine],
        engine,
      },
      { ...limits, ...jailLimits },
    );
  };
  const cgroups = () =>
    readdirSync(dirname(join("/sys/fs/cgroup", currentCgroup()))).filter((f) =>
      f.startsWith("jail-"),
    );
  const currentCgroup = () =>
    execFileSync("cut", ["-d:", "-f3", "/proc/self/cgroup"], { encoding: "utf8" }).trim();

  const ask = (jail: Jail, text: string): Promise<string> =>
    new Promise((resolve) => {
      const decoder = new FrameDecoder(1 << 20);
      jail.stdout.on("data", (chunk: Uint8Array) => {
        const [first] = decoder.push(chunk);
        if (first !== undefined) resolve(first);
      });
      jail.stdin.write(encodeFrame(text));
    });

  it("runs a worker on stdio, with no file or name of the host in sight", async () => {
    const jail = await start(`
      const fs = require("fs");
      const list = (dir) => { try { return fs.readdirSync(dir).sort(); } catch (e) { return e.code; } };
      const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (e) { return e.code; } };
      const seen = { root: list("/"), passwd: fs.existsSync("/etc/passwd"),
        host: require("os").hostname(), cmdline: read("/proc/cmdline"),
        cwd: process.cwd(), caps: /CapEff:\\s+0+$/m.test(fs.readFileSync("/proc/self/status", "utf8")) };
      process.stdout.write("Content-Length: " + Buffer.byteLength(JSON.stringify(seen)) + "\\r\\n\\r\\n" + JSON.stringify(seen));
      setInterval(() => {}, 1000);
    `);
    const seen = JSON.parse(await ask(jail, "{}"));
    expect(seen.passwd).toBe(false);
    expect(seen.host).toBe("jail");
    expect(seen.cmdline).toBe("EACCES");
    expect(seen.cwd).toBe("/work");
    expect(seen.caps).toBe(true);
    // Landlock refuses to list the jail's root; on a kernel without it, the root holds the mounts alone.
    if (abi > 0) expect(seen.root).toBe("EACCES");
    else
      expect(seen.root).toEqual(
        ["dev", "nix", "proc", "tmp", "work"].filter((n) => seen.root.includes(n)),
      );
    await jail.kill();
    expect(cgroups()).toEqual([]);
  });

  it("lets no program that the worker starts open the worker's output, nor its memory further than the host does", async () => {
    const jail = await start(`
      const program = \`
        const fs = require("fs");
        const open = (name, mode) => {
          try { fs.openSync("/proc/" + process.ppid + "/" + name, mode); return "opened"; } catch (e) { return e.code; }
        };
        console.log(JSON.stringify([open("fd/1", "w"), open("mem", "r"), open("mem", "r+")]));
      \`;
      const seen = require("child_process").execFileSync(process.execPath, ["-e", program], { encoding: "utf8" }).trim();
      process.stdout.write("Content-Length: " + seen.length + "\\r\\n\\r\\n" + seen);
      setInterval(() => {}, 1000);
    `);
    // The output is a socket, which nobody opens by its name. The memory is kept by the host's Yama,
    // where it is on, and from writing by Landlock too.
    const scope = "/proc/sys/kernel/yama/ptrace_scope";
    const yama = existsSync(scope) && Number(readFileSync(scope, "utf8")) > 0;
    expect(JSON.parse(await ask(jail, "{}"))).toEqual([
      "ENXIO",
      yama ? "EACCES" : "opened",
      yama || abi > 0 ? "EACCES" : "opened",
    ]);
    await jail.kill();
  });

  it("ends a jail over its memory and says why", async () => {
    const jail = await start(`
      const chunks = [];
      for (;;) chunks.push(Buffer.alloc(8 * 1024 * 1024, 1));
    `);
    expect((await jail.exited).limit).toBe("memory");
    expect(cgroups()).toEqual([]);
  });

  it("ends a fork bomb at the process limit", async () => {
    const jail = await start(
      `
      const { spawn } = require("child_process");
      for (let i = 0; i < 1000; i++) { try { spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"]); } catch {} }
      setInterval(() => {}, 1000);
    `,
      { pids: 8 },
    );
    expect((await jail.exited).limit).toBe("processes");
    expect(cgroups()).toEqual([]);
  });

  it("gives a jail the disk it is told, in one file too, and no more", async () => {
    const written = async (diskMiB: number) => {
      const jail = await start(
        `
        const fs = require("fs");
        const file = fs.openSync("/work/big", "w");
        let mib = 0;
        try { for (; mib < 150; mib++) fs.writeSync(file, Buffer.alloc(1 << 20)); } catch {}
        process.stdout.write("Content-Length: " + String(mib).length + "\\r\\n\\r\\n" + mib);
        setInterval(() => {}, 1000);
      `,
        { diskMiB, memoryMiB: 512 },
      );
      const mib = Number(await ask(jail, "{}"));
      await jail.kill();
      return mib;
    };
    expect(await written(200)).toBe(150);
    expect(await written(64)).toBeLessThanOrEqual(64);
  });

  it("ends a jail killed the moment it was spawned", async () => {
    // The shell joins the cgroup as its first act: a kill that comes first must not miss it.
    for (let i = 0; i < 10; i++) {
      const jail = await start("setInterval(() => {}, 1000);");
      await jail.kill();
      expect(cgroups()).toEqual([]);
    }
  });

  it("leaves no process behind a killed jail", async () => {
    const jail = await start(`
      require("child_process").spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" }).unref();
      setInterval(() => {}, 1000);
    `);
    await new Promise((r) => setTimeout(r, 500));
    await jail.kill();
    expect(cgroups()).toEqual([]);
  });
});
