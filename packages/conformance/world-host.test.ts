// SPDX-License-Identifier: MIT OR Apache-2.0
import { spawn } from "node:child_process";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { toyManifest } from "../protocol/fixtures.ts";
import { NODE_REQUIREMENTS } from "../kernel/node.ts";
import { encodeFrame, FrameDecoder, REQUIREMENTS, type Variant } from "../protocol/index.ts";
import { EXIT_NO_RUNTIME, runnableVariants, runWorld } from "./world-host.ts";

const variant = (extra: Partial<Variant> = {}): Variant => ({
  runtime: "js",
  entry: "w.js",
  files: [],
  policy: "plain",
  ...extra,
});

describe("the hosted world's variant (D160)", () => {
  it("skips a variant whose requirement this host does not know, and runs one whose requirement holds", () => {
    const plain = variant();
    const threaded = variant({ requires: ["threads"] });
    expect(runnableVariants({ variants: [variant({ requires: ["gpu"] }), plain] })).toEqual([
      plain,
    ]);
    expect(runnableVariants({ variants: [variant({ requires: ["toString"] })] })).toEqual([]);
    expect(runnableVariants({ variants: [threaded, plain] })).toEqual([threaded, plain]);
  });

  it("runs a requirement exactly where the kernel's Node.js rows say it holds", () => {
    for (const need of REQUIREMENTS) {
      const holds = NODE_REQUIREMENTS[need].known({ foreign: false }) === undefined;
      expect(runnableVariants({ variants: [variant({ requires: [need] })] }).length).toBe(
        holds ? 1 : 0,
      );
    }
  });

  it("reads a manifest with a requirement it does not know, and has no variant to run", async () => {
    const dir = await mkdtemp(join(tmpdir(), "world-"));
    const manifest = toyManifest() as { workers: { id: string; variants: Variant[] }[] };
    const worker = manifest.workers[0];
    if (!worker) throw new Error("the toy has a worker");
    worker.variants = worker.variants.map((v) => ({ ...v, requires: ["gpu"] }));
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
    const stderr = new PassThrough();
    let said = "";
    stderr.on("data", (chunk: Buffer) => {
      said += chunk.toString();
    });
    const io = { stdin: new PassThrough(), stdout: new PassThrough(), stderr };
    expect(await runWorld(dir, worker.id, io)).toBe(EXIT_NO_RUNTIME);
    expect(said).toContain("no variant");
  });
});

it("keeps what a worker, or one it starts, prints on its console out of the messages", async () => {
  const dir = await mkdtemp(join(tmpdir(), "world-"));
  await cp(join(import.meta.dirname, "fixtures", "echo"), dir, { recursive: true });
  // A whole message, printed: read from stdout it would be the worker's word to the page.
  const prints = (by: string) => {
    const message = JSON.stringify({ jsonrpc: "2.0", method: `forged/${by}`, params: {} });
    return `console.log(${JSON.stringify(Buffer.from(encodeFrame(message)).toString())});`;
  };
  const server = join(dir, "server.js");
  await writeFile(
    server,
    `${await readFile(server, "utf8")}
${prints("worker")}
new Worker(URL.createObjectURL(new Blob([${JSON.stringify(prints("nested"))}])));`,
  );
  await assemble(
    dir,
    JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource,
  );

  const cli = join(import.meta.dirname, "world-cli.ts");
  const world = spawn(process.execPath, [cli, "worker", "world", dir, "server"]);
  const stdout: Buffer[] = [];
  world.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
  let stderr = "";
  world.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
  const ended = new Promise((resolve) => world.on("exit", resolve));
  const params = { capabilities: {} };
  for (const request of [
    { id: 1, method: "initialize", params },
    { id: 2, method: "shutdown" },
  ])
    world.stdin.write(encodeFrame(JSON.stringify({ jsonrpc: "2.0", ...request })));
  const all = () => stderr + Buffer.concat(stdout);
  for (const heard of ["forged/worker", "forged/nested", '"id":2'])
    await expect.poll(all, { timeout: 10_000 }).toContain(heard);
  world.stdin.end();
  await ended;
  const answers = new FrameDecoder(1e6).push(Buffer.concat(stdout)).map((m) => JSON.parse(m));
  expect(answers.map(({ id, method }) => id ?? method)).toEqual([1, 2]);
  expect(stderr).toContain("forged/worker");
  expect(stderr).toContain("forged/nested");
});
