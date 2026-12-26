import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { writeEngine } from "../build/engines.ts";
import { echoEngines, echoPackage } from "../build/fixtures.ts";
import { startEngines } from "./engines.ts";
import { checkPackage } from "./kit.ts";
import { startPackage } from "./language.ts";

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

describe("a worker that does not start says why, to its own author", () => {
  /** What the kit and `startPackage` say of the echo package whose worker is started with `hosted`. */
  const failures = async (hosted: string[]) => {
    const dir = await echoPackage();
    const engines = await mkdtemp(join(tmpdir(), "engines-"));
    await writeEngine(dir, engines, { hosted });
    const { remote, close } = await startEngines(engines);
    try {
      const findings = await checkPackage(dir, { remote, patienceMs: 5000 });
      const kit = findings.flatMap(({ ok, message }) => (ok ? [] : [message ?? ""])).join("\n");
      const started = await startPackage(dir, { remote }).then(
        async (pkg) => {
          await pkg.close();
          return "started";
        },
        (error: Error) => error.message,
      );
      return { kit, started };
    } finally {
      await close();
    }
  };

  it("where the command is not there", async () => {
    const { kit, started } = await failures(["/no/such/program"]);
    for (const said of [kit, started]) expect(said).toMatch(/\/no\/such\/program.*ENOENT/);
  }, 20_000);

  it("where the program ends at its first line", async () => {
    const program = join(await mkdtemp(join(tmpdir(), "worker-")), "worker.mjs");
    // What it writes reaches the author's terminal as text.
    const said = String.raw`\u001b[2J\u001b[31mred\u001b[0m\r\nok   examples\u009b\n\r[error] no\n\t[12:00:01] on\n`;
    await writeFile(
      program,
      `import fs from "node:fs"; fs.writeSync(2, "${said}"); await import("no-such-package");\n`,
    );
    const { kit, started } = await failures([process.execPath, program]);
    for (const said of [kit, started]) {
      expect(said).toMatch(/ERR_MODULE_NOT_FOUND/);
      // A line may begin with a bracket.
      expect(said).toContain("red\n    ok   examples\n    [error] no\n    \t[12:00:01] on\n");
      expect(said).not.toMatch(/(?![\n\t])\p{Cc}/u);
    }
  }, 20_000);
});

it("warns of CPU time that a few long runs of a reader use up", async () => {
  const dir = await echoPackage();
  const engines = await mkdtemp(join(tmpdir(), "engines-"));
  const made = await writeEngine(dir, engines, {
    hosted: [process.execPath, join(import.meta.dirname, "..", "build", "cli.ts")],
  });
  const file = join(made.dir, "remote.json");
  const spec = JSON.parse(await readFile(file, "utf8"));
  const said = async (cpuSeconds: number) => {
    spec.workers.server.limits = { cpuSeconds };
    await writeFile(file, JSON.stringify(spec));
    const { remote, close } = await startEngines(engines);
    try {
      const findings = await checkPackage(dir, { remote, patienceMs: 5000 });
      return findings.find((f) => f.check === "remote.json");
    } finally {
      await close();
    }
  };
  expect(await said(2)).toMatchObject({
    ok: true,
    message: expect.stringMatching(/^warning: `cpuSeconds` .* worker server asks for 2 s$/),
  });
  expect(await said(3600)).toEqual({ check: "remote.json", ok: true });
}, 30_000);
