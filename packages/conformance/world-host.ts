/**
 * `paidia worker world <package-dir> <worker>`: a package's browser
 * worker, hosted under Node on stdin and stdout, for a remote (docs/plan.md
 * D71, docs/protocol.md §3.2). It is the kit's world (./node-host.ts,
 * ../frame/world.ts) behind LSP framing: the worker's first variant whose
 * requirements hold under Node.js (every word of the vocabulary, D160) and whose probes this Node passes, with the package's files
 * read from disk, a `fetch` that answers only them, and no `process`. What contains the package is the
 * remote's jail, not this world. Every existing package runs on a remote this way,
 * unchanged.
 *
 * No language is named here: the package says what runs.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
  encodeFrame,
  formatIssues,
  FrameDecoder,
  type Manifest,
  readManifest,
  REQUIREMENTS,
  type Variant,
  type WorkerDecl,
} from "../protocol/index.ts";
import { workerError } from "../frame/failure.ts";
import { hasProbe } from "./findings.ts";
import { type NodeWorker, startNodeWorker } from "./node-host.ts";

/** The exit status for "no variant of this worker can run in this Node.js": a remote closes 4404. */
export const EXIT_NO_RUNTIME = 3;
/** The largest message the world accepts from the page, as a host's own cap (docs/protocol.md §3.1). */
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

export interface WorldIo {
  stdin: Readable;
  stdout: Writable;
  stderr: Writable;
}

/**
 * The variants of `worker` that can run under this Node.js, in order: each requirement a word of
 * `REQUIREMENTS`, which all hold here as the kernel's `NODE_REQUIREMENTS` says (one this version
 * cannot read requires a word that is none, D209), and each probe passed. The world reads the
 * vocabulary, not the kernel, so that a jail holds no kernel; a test holds the two equal.
 */
export function runnableVariants(worker: Pick<WorkerDecl, "variants">): Variant[] {
  const holds = (need: string) => (REQUIREMENTS as readonly string[]).includes(need);
  return worker.variants.filter(
    (v) => (v.requires ?? []).every(holds) && (v.probes ?? []).every(hasProbe),
  );
}

/** The exit status when the worker ends. */
export async function runWorld(dir: string, workerId: string, io: WorldIo): Promise<number> {
  const say = (text: string) => io.stderr.write(`${text}\n`);
  let manifest: Manifest;
  try {
    const result = readManifest(JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")));
    if (!result.ok) {
      say(`manifest.json: ${formatIssues(result.issues)}`);
      return 2;
    }
    manifest = result.value;
  } catch (error) {
    say(String(error));
    return 2;
  }
  const worker = manifest.workers.find((w) => w.id === workerId);
  if (!worker) {
    say(`the package has no worker ${workerId}`);
    return 2;
  }
  const runnable = runnableVariants(worker);
  if (runnable.length === 0) {
    say(`no variant of worker ${workerId} can run in this Node.js`);
    return EXIT_NO_RUNTIME;
  }

  // Messages from the page wait here until a variant is up.
  const pending: string[] = [];
  let node: NodeWorker | undefined;
  const decoder = new FrameDecoder(MAX_MESSAGE_BYTES);
  const stdinEnded = new Promise<number>((resolve) => {
    io.stdin.on("data", (chunk: Uint8Array) => {
      try {
        for (const message of decoder.push(chunk)) {
          if (node) node.channel.send(message);
          else pending.push(message);
        }
      } catch (error) {
        say(error instanceof Error ? error.message : String(error));
        resolve(1);
      }
    });
    io.stdin.on("end", () => resolve(0));
    io.stdin.on("error", () => resolve(1));
  });

  // As a host does: the next variant if one does not start.
  let started: NodeWorker | undefined;
  for (const variant of runnable) {
    const candidate = startNodeWorker(dir, variant as Variant);
    try {
      await Promise.race([
        candidate.ready,
        stdinEnded.then(() => Promise.reject(workerError("stdin ended"))),
      ]);
      started = candidate;
      break;
    } catch (error) {
      say(`variant ${variant.runtime}: ${error instanceof Error ? error.stack : String(error)}`);
      await candidate.terminate();
    }
  }
  if (!started) return 1;
  const up = started;
  node = up;
  up.channel.subscribe((message) => {
    io.stdout.write(encodeFrame(message));
  });
  for (const message of pending.splice(0)) up.channel.send(message);

  const failed = up.exited.then((why) => {
    if (why === undefined) return 0;
    // stderr is the operator's log: the page hears only that the process ended.
    say(why.stack ?? why.message);
    return 1;
  });
  const status = await Promise.race([stdinEnded, failed]);
  for (const what of up.refused) say(`refused: ${what}`);
  await up.terminate();
  io.stdin.pause();
  return status;
}
