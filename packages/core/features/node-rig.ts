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
import { nodeLauncher } from "../../conformance/node-host.ts";
import { Engine, type Launched } from "../../testing/node.ts";
import type { Manifest, PlaygroundError, Role, Variant } from "../../protocol/index.ts";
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

/** The engine as a test drives it. */
export interface TestEngine {
  /** Restarts the workers, as the engine does when one of them fails. Set by the rig. */
  restart?: (reason: string) => Promise<void>;
  /**
   * The package has a first variant that declares `input` and needs threads, which the engine
   * finds missing only as it starts: it then runs the second.
   */
  fallsBack?: boolean;
  /** The output `run`, which has an option, follows the code too. */
  follows?: boolean;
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
  whole: Manifest,
  variant: Variant,
  roles?: readonly Role[],
): NonNullable<ConstructorParameters<typeof Engine>[0]["remote"]> => ({
  name: "run",
  host: "run.example.org",
  prefer: "remote",
  ...(roles ? { roles } : {}),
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
      return nodeLauncher(dir, whole).start(id, variant.entry, variant.module ?? false, files);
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
  const { dir, manifest: echo } = await echoPackage();
  const twice = (variants: readonly Variant[]) =>
    variants.flatMap((v) => [{ ...v, features: ["input" as const], requires: ["threads"] }, v]);
  const whole = driven.fallsBack
    ? { ...echo, workers: echo.workers.map((w) => ({ ...w, variants: twice(w.variants) })) }
    : driven.follows
      ? {
          ...echo,
          outputs: echo.outputs.map((o) =>
            o.id === "run" ? { ...o, triggers: [...o.triggers, "change" as const] } : o,
          ),
        }
      : echo;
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
  const remote = server && variant && remoteFor(server, dir, whole, variant, ["lsp"]);
  const base = pathToFileURL(`${dir}/`);
  const engine = new Engine({
    manifest,
    base,
    launch: async () => {
      const launcher = nodeLauncher(dir, whole);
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
    isolation: { refused: () => undefined, probe: async () => "no shared memory" },
    ...(remote ? { remote } : {}),
  });
  if (server) {
    server.asked = 0;
    server.here = 0;
  }
  driven.restart = (reason) => engine.restart(reason);
  return fakeLanguage({ manifest, engine, ...(remote ? { remoteAllowed: remote.allowed } : {}) });
}

/**
 * The test package at `from` as the registry gives it, its workers in worker threads, every probe
 * passed. With `away`, they run on a remote of the site, which starts them whenever it is asked,
 * as the page's registry lets it for an autorun's text (D123); whether the reader agreed is the
 * language's own to say.
 */
export async function languageFrom(from: string, away?: TestRemote): Promise<unknown> {
  const { dir, manifest } = await assembledPackage(from);
  const [variant] = manifest.workers[0]?.variants ?? [];
  const remote = away && variant && remoteFor(away, dir, manifest, variant);
  const engine = new Engine({
    manifest,
    base: pathToFileURL(`${dir}/`),
    launch: async () => nodeLauncher(dir, manifest),
    fetch: async (url) => new Response(await readFile(fileURLToPath(url))),
    missing: () => [],
    ...(remote ? { remote } : {}),
  });
  return fakeLanguage({ manifest, engine });
}
