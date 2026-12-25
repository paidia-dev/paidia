// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir } from "node:fs/promises";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDefaultHighWaterMark } from "node:stream";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { type JailLimits, unsafeProcess } from "./sandbox.ts";

it("a plain process ends with the program that an error ends, and so do what it started and its folder", async () => {
  // What the worker starts holds a connection to this test while it lives, half a minute at most. It
  // is a group of its own, which the worker ends when it is asked to end.
  const lifeline = createServer().listen(0, "127.0.0.1");
  await once(lifeline, "listening");
  const { port } = lifeline.address() as AddressInfo;
  const worker = once(lifeline, "connection") as Promise<[Socket]>;
  const workerGone = worker.then(([socket]) =>
    once(
      socket.on("error", () => {}),
      "close",
    ),
  );
  const held = `require("node:net").connect(${port}, "127.0.0.1"); setTimeout(() => process.exit(), 30000)`;
  const code = `const child = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(held)}], { detached: true });
    process.on("SIGTERM", () => { child.kill(); process.exit(); });`;
  const folders = await mkdtemp(join(tmpdir(), "folders-"));
  const starter = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { unsafeProcess } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "sandbox.ts")).href)};
       const command = [process.execPath, "-e", ${JSON.stringify(code)}];
       await unsafeProcess().spawn({ command, env: {}, closure: [], engine: "" }, {});
       process.stdin.once("data", () => { throw new Error("nobody catches this"); });`,
    ],
    { stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, TMPDIR: folders } },
  );
  await worker;
  starter.stdin.write("now");
  expect(await once(starter, "exit")).toEqual([1, null]);
  await workerGone;
  expect(await readdir(folders)).toEqual([]);
  lifeline.close();
}, 20_000);

it("a pipe that nobody reads on takes little in, and other streams keep their size", async () => {
  const usual = getDefaultHighWaterMark(false);
  const spec = { command: [process.execPath, "-e", ""], env: {}, closure: [], engine: "" };
  const jail = await unsafeProcess().spawn(spec, {} as JailLimits);
  expect(jail.stdout.readableHighWaterMark).toBe(4096);
  expect(getDefaultHighWaterMark(false)).toBe(usual);
  await jail.kill();
});
