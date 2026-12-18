// SPDX-License-Identifier: MIT OR Apache-2.0
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { toyManifest } from "../protocol/fixtures.ts";
import { NODE_REQUIREMENTS } from "../kernel/node.ts";
import { REQUIREMENTS, type Variant } from "../protocol/index.ts";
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
