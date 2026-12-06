/**
 * A model over a real engine under Node (docs/plan.md D117): the echo fixture, assembled, its
 * worker run in a worker thread by the kernel's Node entry. A feature that talks to an engine
 * is tested alone on the model core with it. Not shipped (`tsconfig.npm.json` excludes it).
 */
import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assemble, type ManifestSource } from "../../build/assemble.ts";
import { startNodeWorker } from "../../conformance/node-host.ts";
import { Engine, type Launched, type Launcher } from "../../testing/node.ts";
import type { Manifest, Variant } from "../../protocol/index.ts";
import { fakeLanguage } from "../kernel-fake.ts";

const fixture = join(import.meta.dirname, "..", "..", "conformance", "fixtures", "echo");

/** The echo package assembled in a directory of its own. */
export async function echoPackage(): Promise<{ dir: string; manifest: Manifest }> {
  const dir = await mkdtemp(join(tmpdir(), "feature-"));
  await cp(fixture, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await assemble(dir, source);
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
  return { dir, manifest };
}

/** A launcher that runs a package's workers in worker threads. */
function launcherFor(dir: string): Launcher {
  return {
    start(_id, entry, module, files): Launched {
      const variant = {
        entry,
        module,
        files: Object.keys(files).map((path) => ({ path })),
      } as unknown as Variant;
      const worker = startNodeWorker(dir, variant);
      return {
        channel: worker.channel,
        ready: worker.ready,
        onFailed: (handler) => void worker.exited.then(() => handler("the worker ended")),
        refused: worker.refused,
        stop: () => void worker.terminate(),
      };
    },
    close: () => {},
  };
}

/** The package as the registry gives it, over an engine that starts its workers in Node. */
export async function echoLanguage(): Promise<unknown> {
  const { dir, manifest } = await echoPackage();
  const base = pathToFileURL(`${dir}/`);
  const engine = new Engine({
    manifest,
    base,
    launch: async () => launcherFor(dir),
    fetch: async (url) => new Response(await readFile(fileURLToPath(url))),
    missing: () => [],
  });
  return fakeLanguage({ manifest, engine });
}
