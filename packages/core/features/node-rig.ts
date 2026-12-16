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
import type { Manifest, PlaygroundError, Variant } from "../../protocol/index.ts";
import { fakeLanguage } from "../kernel-fake.ts";

const fixture = join(import.meta.dirname, "..", "..", "conformance", "fixtures", "echo");

/** A package from `from` (a directory with a `source.json`), assembled in a directory of its own. */
async function assembledPackage(from: string): Promise<{ dir: string; manifest: Manifest }> {
  const dir = await mkdtemp(join(tmpdir(), "feature-"));
  await cp(from, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await assemble(dir, source);
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
  return { dir, manifest };
}

/** The echo package assembled in a directory of its own. */
export const echoPackage = () => assembledPackage(fixture);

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
      let stopped = false;
      return {
        channel: worker.channel,
        ready: worker.ready,
        onFailed: (handler) =>
          void worker.exited.then(() => {
            if (!stopped) handler("the worker ended");
          }),
        refused: worker.refused,
        stop: () => {
          stopped = true;
          void worker.terminate();
        },
      };
    },
    close: () => {},
  };
}

/** The engine as a test drives it. */
export interface TestEngine {
  /** Restarts the workers, as the engine does when one of them fails. Set by the rig. */
  restart?: (reason: string) => Promise<void>;
}

/** A site's remote, as a test sets it while the model lives. */
export interface TestRemote extends TestEngine {
  /** Whether the reader agreed to send code there. */
  agreed: boolean;
  /** Why it refuses every worker; unset, it runs the echo worker. */
  refuses?: PlaygroundError | undefined;
  /** How many workers it was asked to start. Counted by the rig, from 0. */
  asked?: number;
  /** How many workers were started here instead. Counted by the rig, from 0. */
  here?: number;
}

const remoteFor = (
  server: TestRemote,
  dir: string,
  variant: Variant,
): NonNullable<ConstructorParameters<typeof Engine>[0]["remote"]> => ({
  name: "run",
  host: "run.example.org",
  prefer: "remote",
  roles: ["lsp"],
  allowed: () => server.agreed,
  launcher: async () => ({
    start: (id): Launched => {
      server.asked = (server.asked ?? 0) + 1;
      if (server.refuses) {
        const ready = Promise.reject(server.refuses);
        ready.catch(() => {});
        const channel = { send: () => {}, subscribe: () => {}, unsubscribe: () => {} };
        return { channel, ready, onFailed: () => {}, refused: [], stop: () => {} };
      }
      const files = Object.fromEntries(variant.files.map((f) => [f.path, new Blob()]));
      return launcherFor(dir).start(id, variant.entry, variant.module ?? false, files);
    },
    close: () => {},
  }),
});

/**
 * The package as the registry gives it, over an engine that starts its workers in Node. With
 * `server`, the language server is a second worker with no browser variant (D99), and runs on
 * that remote (D125).
 */
export async function echoLanguage(
  server?: TestRemote,
  driven: TestEngine = server ?? {},
): Promise<unknown> {
  const { dir, manifest: whole } = await echoPackage();
  const manifest: Manifest = server
    ? {
        ...whole,
        workers: [
          ...whole.workers.map((w) => ({ ...w, serves: ["outputs" as const] })),
          { id: "native", serves: ["lsp"], variants: [] },
        ],
      }
    : whole;
  const [variant] = whole.workers[0]?.variants ?? [];
  const remote = server && variant && remoteFor(server, dir, variant);
  const base = pathToFileURL(`${dir}/`);
  const engine = new Engine({
    manifest,
    base,
    launch: async () => {
      const launcher = launcherFor(dir);
      return {
        ...launcher,
        start: (...args) => {
          if (server) server.here = (server.here ?? 0) + 1;
          return launcher.start(...args);
        },
      };
    },
    fetch: async (url) => new Response(await readFile(fileURLToPath(url))),
    missing: () => [],
    ...(remote ? { remote } : {}),
  });
  if (server) {
    server.asked = 0;
    server.here = 0;
  }
  driven.restart = (reason) => engine.restart(reason);
  return fakeLanguage({ manifest, engine, ...(remote ? { remoteAllowed: remote.allowed } : {}) });
}

/** The test package at `from` as the registry gives it, its workers in worker threads, every probe passed. */
export async function languageFrom(from: string): Promise<unknown> {
  const { dir, manifest } = await assembledPackage(from);
  const engine = new Engine({
    manifest,
    base: pathToFileURL(`${dir}/`),
    launch: async () => launcherFor(dir),
    fetch: async (url) => new Response(await readFile(fileURLToPath(url))),
    missing: () => [],
  });
  return fakeLanguage({ manifest, engine });
}
