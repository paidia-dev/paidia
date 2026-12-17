// SPDX-License-Identifier: AGPL-3.0-or-later
// The jail on a host that has what it needs: bubblewrap, user namespaces and
// a delegated cgroup. Run them with
//   PAIDIA_SECCOMP=<file> systemd-run --user --scope -p Delegate=yes \
//     --setenv=PAIDIA_SECCOMP vitest run packages/remote/bubblewrap.test.ts
// Elsewhere they are skipped; `checks.remote-vm` runs the same jail, and the
// escape list, on a NixOS machine in every `check`.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeFrame, FrameDecoder } from "../protocol/index.ts";
import { bubblewrap, bubblewrapArgs } from "./bubblewrap.ts";
import type { Jail, JailLimits } from "./sandbox.ts";

const seccomp = process.env["PAIDIA_SECCOMP"];
const limits: JailLimits = {
  memoryMiB: 128,
  cpuSeconds: 60,
  wallSeconds: 60,
  idleSeconds: 60,
  busyMs: 60_000,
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
      {},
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
    const args = (over: object) => () => bubblewrapArgs({ ...spec, ...over }, {}, 3);
    expect(args({ env: { A: "1\0--share-net" } })).toThrow(/NUL/);
    expect(args({ closure: ["/s/a\0/\0/host"] })).toThrow(/NUL/);
    expect(args({})).not.toThrow();
  });

  it("never lets a worker's environment replace the work directory", () => {
    const args = bubblewrapArgs(
      { command: ["x"], env: { PLAYGROUND_WORK: "/evil" }, closure: [], engine: "/e" },
      {},
      3,
    );
    expect(args.join(" ")).toContain("--setenv PLAYGROUND_WORK /work");
    expect(args.join(" ")).not.toContain("/evil");
  });
});

describe.skipIf(!seccomp || !existsSync("/sys/fs/cgroup"))("the jail", () => {
  const node = process.execPath;
  // The suite's body runs even when it is skipped: ask only where it will be used.
  const closure = seccomp
    ? execFileSync("nix-store", ["-qR", node], { encoding: "utf8" }).split("\n").filter(Boolean)
    : [];
  const sandbox = bubblewrap({ seccomp: seccomp as string, pollMs: 100 });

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

  it("runs a worker on stdio, with nothing of the host in sight", async () => {
    const jail = await start(`
      const fs = require("fs");
      const seen = { root: fs.readdirSync("/").sort(), passwd: fs.existsSync("/etc/passwd"),
        cwd: process.cwd(), caps: /CapEff:\\s+0+$/m.test(fs.readFileSync("/proc/self/status", "utf8")) };
      process.stdout.write("Content-Length: " + Buffer.byteLength(JSON.stringify(seen)) + "\\r\\n\\r\\n" + JSON.stringify(seen));
      setInterval(() => {}, 1000);
    `);
    const seen = JSON.parse(await ask(jail, "{}"));
    expect(seen.passwd).toBe(false);
    expect(seen.cwd).toBe("/work");
    expect(seen.caps).toBe(true);
    expect(seen.root).toEqual(
      ["dev", "nix", "proc", "tmp", "work"].filter((n) => seen.root.includes(n)),
    );
    await jail.kill();
    expect(cgroups()).toEqual([]);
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
      {},
      bubblewrap({ seccomp: seccomp as string, pollMs: 100, pids: 8 }),
    );
    expect((await jail.exited).limit).toBe("processes");
    expect(cgroups()).toEqual([]);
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
