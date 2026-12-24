import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { echoEngines, echoPackage } from "../build/fixtures.ts";

/** Whether something listens on `port` of this machine. */
const listens = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => resolve(true)).once("error", () => resolve(false));
    socket.once("close", () => socket.destroy());
  });

/** How many processes name `word` in their command line; 0 where the system does not say. */
async function processesWith(word: string): Promise<number> {
  const ids = (await readdir("/proc").catch(() => [])).filter((name) => /^\d+$/.test(name));
  const lines = await Promise.all(
    ids.map((id) => readFile(`/proc/${id}/cmdline`, "utf8").catch(() => "")),
  );
  return lines.filter((line) => line.includes(word)).length;
}

it("starts a remote that ends with the program that started it, also when that one is killed", async () => {
  // A directory of this test alone, which names its two processes.
  const engines = await echoEngines(await echoPackage());
  const starter = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { startEngines } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "engines.ts")).href)};
       const { remote } = await startEngines(process.argv[1]);
       console.log(remote.url);
       // It ends by itself if this test does not end it, and the remote with it.
       setTimeout(() => {}, 30_000);`,
      engines,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const url = await new Promise<string>((resolve, reject) => {
    starter.stdout.setEncoding("utf8").once("data", (text: string) => resolve(text.trim()));
    starter.once("exit", (code) => reject(new Error(`the starter ended, exit ${code}`)));
  });
  const port = Number(new URL(url).port);
  expect(await listens(port)).toBe(true);
  if (process.platform === "linux") expect(await processesWith(engines)).toBe(2);
  // No signal to answer, and no `exit` event: only the end of the pipe tells the remote.
  starter.kill("SIGKILL");
  await expect
    .poll(async () => [await listens(port), await processesWith(engines)], { timeout: 10_000 })
    .toEqual([false, 0]);
}, 20_000);
