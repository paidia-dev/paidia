// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawn } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

it("a plain process ends with the program that started it, also one that an error ends", async () => {
  // The worker holds a connection to this test while it lives, half a minute at most.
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
  const code = `require("node:net").connect(${port}, "127.0.0.1"); setTimeout(() => process.exit(), 30000)`;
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
    { stdio: ["pipe", "ignore", "ignore"] },
  );
  await worker;
  starter.stdin.write("now");
  expect(await once(starter, "exit")).toEqual([1, null]);
  await workerGone;
  lifeline.close();
}, 20_000);
