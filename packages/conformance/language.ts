/**
 * A language package's own checks under Node.js (D155): its workers started from the built
 * package's directory, driven as a page drives them, by the protocol's types. The workers run in
 * the world the sandbox frame gives them (./node-worker.ts) behind the page's engine, so a run has
 * the page's limits (the output's `timeoutMs`, per step), its restarts and its checks of what a
 * worker says.
 *
 *   const pkg = await startPackage("result");
 *   const uri = pkg.open("print(1)");
 *   const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
 *   assert.equal(printedText(run.items), "1\n");
 *   await pkg.close();
 *
 * Exported as `@paidia/core/conformance` (./index.ts), under the semver guarantee. The engine,
 * its router and its client stay the kernel's.
 */
import { readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { asTimeout, Client, Engine, RpcError } from "../kernel/node.ts";
import { own } from "../protocol/freeze.ts";
import {
  type ActionParams,
  type Diagnostic,
  diagnostic,
  formatIssues,
  type Infer,
  type Item,
  localeTag,
  type Manifest,
  METHOD,
  manifestSchema,
  PAGE_KINDS,
  PlaygroundError,
  type ProduceParams,
  type ProduceResult,
  PROTOCOL_VERSION,
  ROLES,
  type Role,
  sha256Hex,
  validate,
  variantCount,
} from "../protocol/index.ts";
import { array, number, object, oneOf, optional } from "../protocol/schema.ts";
import { nodeLauncher } from "./node-host.ts";
import { type RemoteOptions, remoteLauncher, remoteOptions } from "./remote-host.ts";

export { RpcError };

/** How a package's workers start. */
export interface StartOptions {
  /**
   * The variant they run: an index into each worker's `variants` (a worker with fewer runs its
   * last), whatever this Node.js lacks; if it does not start, no other does. By default the first
   * whose probes this Node.js passes, with the page's fallback. Not with `remote`, where the
   * remote chooses what runs.
   */
  variant?: number;
  /** The roles whose workers start (by default every role). */
  roles?: readonly Role[];
  /** The locale `initialize` names, as a page in that language does (default `en`). */
  locale?: string;
  /** How long `initialize` may take, in ms (default the protocol's 120 000). */
  timeoutMs?: number;
  /**
   * Every worker runs through this remote (docs/protocol.md §8), as `paidia check --remote` runs
   * them, and none in this process: a worker with no browser variant runs only so. A remote on
   * loopback for a package's own checks: `startEngineServer` of `@paidia/remote/testing`
   * (`{ url, token: () => server.ticket() }`). `engines` is not read here.
   */
  remote?: RemoteOptions;
  /**
   * The host features `initialize` names, each served as a page serves it (docs/protocol.md
   * §4.1). Without it the host names none.
   */
  features?: StartFeatures;
}

/** `StartOptions.features`: the host features a language's own checks name, as a page would. */
export interface StartFeatures {
  /**
   * `playground/checking`, the ranges a worker has still to check. Only for a variant that
   * declares `checking` (`variants[].features`): `diagnostics()` then waits while the last
   * `playground/checking` of the document names ranges left. A worker with no browser variant
   * declares none (D162), so for it this names the feature and changes nothing else.
   */
  checking?: boolean;
  /**
   * `playground/input`: each request is answered with the next of these lines, then with the end
   * of input. One list for the client, shared in order by every run of it.
   */
  input?: readonly string[];
}

/** How a run goes. */
export interface RunOptions {
  /** Its limit in ms, for each step a worker names (default the output's `timeoutMs`, as a page). */
  timeoutMs?: number;
  /** Cancels the run: it rejects with the signal's reason. */
  signal?: AbortSignal;
  /** Told each batch of items the worker streams before its answer. */
  onItems?: (items: Item[]) => void;
  /** Told each step the worker begins (`playground/progress`). */
  onStep?: (step: string) => void;
}

/** What a run produced. */
export interface Produced {
  status: ProduceResult["status"];
  /** Every item, in the order the host gets them: the streamed ones, then the answer's. */
  items: Item[];
}

/** A built package's workers, running under Node.js. */
export interface PackageClient {
  /** The package's manifest, checked against its schema. */
  readonly manifest: Manifest;
  /** The variant that runs. */
  readonly variant: number;
  /** What the workers answered to `initialize`. */
  readonly initialized: Infer<typeof METHOD.initialize.result>;
  /**
   * Opens a document with `text` and returns its URI (by default a new one, with the package's
   * first extension). Under a URI already open here, it replaces the document's text.
   */
  open(text: string, options?: { uri?: string }): string;
  /**
   * The diagnostics the server published for `uri` since it was last opened: those that came,
   * or the next. Rejects with a `PlaygroundError` `timeout` after `timeoutMs` (default 60 000),
   * `cancelled` once the package is closed.
   */
  diagnostics(uri: string, options?: { timeoutMs?: number }): Promise<Diagnostic[]>;
  /**
   * Produces an output for a document (`playground/produce`). Rejects with a `PlaygroundError`
   * `timeout` past the limit (with `output`, `step`, `ms`), as a page's run does; with `RpcError`
   * if the worker refused.
   */
  produce(params: ProduceParams, options?: RunOptions): Promise<Produced>;
  /** Presses a button an item offered (`playground/action`). */
  action(params: ActionParams, options?: RunOptions): Promise<Produced>;
  /**
   * Any request, as the server's JSON-RPC method (`textDocument/hover`): its answer, unchecked.
   * Rejects with a `PlaygroundError` `timeout` after `timeoutMs` (by default the engine's watchdog
   * restarts a worker that never answers), `RpcError` if the server answered with an error.
   */
  request(method: string, params?: unknown, options?: { timeoutMs?: number }): Promise<unknown>;
  /** Any notification. */
  notify(method: string, params?: unknown): void;
  /** Hears a notification of `method` from the workers, unchecked; returns what stops it. */
  onNotification(method: string, handler: (params: unknown) => void): () => void;
  /** Stops the workers, and rejects the `diagnostics()` that wait; resolves once the threads ended. */
  close(): Promise<void>;
}

/** `StartOptions`, checked at the call. */
const startOptions = object({
  variant: optional(number({ integer: true, minimum: 0 })),
  roles: optional(array(oneOf(ROLES))),
  locale: optional(localeTag),
  timeoutMs: optional(number({ minimum: 0 })),
  remote: optional(remoteOptions),
});

/** One `diagnostics()` call that waits. */
interface Waiter {
  heard(diagnostics: Diagnostic[]): void;
  fail(error: unknown): void;
}

/** How long `diagnostics()` waits by default, in ms. */
const DIAGNOSTICS_MS = 60_000;

/**
 * Starts the workers of the built package in `dir` (its `manifest.json` and files) and initializes
 * them as a page does. Rejects if the manifest is not valid, or the variant did not start.
 */
export async function startPackage(
  dir: string,
  options: StartOptions = {},
): Promise<PackageClient> {
  if (typeof dir !== "string")
    throw new TypeError("startPackage: dir must be the path of a built package's directory");
  const given = validate(startOptions, options);
  if (!given.ok) throw new TypeError(`startPackage: options: ${formatIssues(given.issues)}`);
  const { variant, roles = ROLES, locale = "en", timeoutMs } = given.value;
  // Its functions as given: the schema checked that they are functions.
  const { remote } = options;
  if (variant !== undefined && remote !== undefined)
    throw new TypeError(
      "startPackage: options: variant chooses what runs in this process; through a remote, the remote chooses",
    );
  const path = join(dir, "manifest.json");
  const bytes = await readFile(path);
  const read = validate(manifestSchema, JSON.parse(bytes.toString("utf8")));
  if (!read.ok) throw new Error(`${path}: ${formatIssues(read.issues)}`);
  const manifest = read.value;
  const count = variantCount(manifest);
  if (variant !== undefined && variant >= count)
    throw new TypeError(
      `startPackage: variant must be an integer from 0 to ${count - 1}, the package's variants`,
    );
  // Through a remote, every worker goes there (`prefer: "remote"`) and none starts here.
  const target = remote;
  const away = target
    ? remoteLauncher(target, { package: manifest.id, build: await sha256Hex(bytes) })
    : undefined;
  const launcher = away ?? nodeLauncher(dir, manifest);
  const engine = new Engine({
    manifest,
    base: pathToFileURL(resolve(dir) + sep),
    // The engine falls back here when the remote refuses: the start fails with the remote's reason.
    launch: async () => {
      if (!away) return launcher;
      throw away.refusal() ?? new Error("through a remote, no worker runs in this process");
    },
    ...(target
      ? {
          remote: {
            name: "check",
            host: new URL(target.url).host,
            prefer: "remote" as const,
            launcher: async () => launcher,
            allowed: () => true,
          },
        }
      : {}),
    fetch: async (url) => new Response(await readFile(fileURLToPath(url))),
    // A variant asked for runs whatever this Node.js lacks, or the start fails: no fallback.
    ...(variant === undefined ? {} : { variant }),
  });
  // Before the workers start, to answer a server's own requests (an unknown one with an error).
  const client = new Client(engine.channel);
  const published = new Map<string, Diagnostic[]>();
  const waiting = new Map<string, Set<Waiter>>();
  let closed = false;
  const close = async () => {
    closed = true;
    for (const set of waiting.values())
      for (const waiter of set)
        waiter.fail(new PlaygroundError("cancelled", "the package's workers were stopped"));
    waiting.clear();
    client.close();
    engine.close();
    await launcher.stopped();
  };

  client.onNotification(METHOD.diagnostics.name, (params) => {
    const checked = validate(METHOD.diagnostics.params, params);
    if (!checked.ok) return;
    // Each that is no diagnostic is left out, as the page leaves it out.
    const diagnostics = (checked.value.diagnostics ?? []).flatMap((d) => {
      const one = validate(diagnostic, d);
      return one.ok ? [one.value] : [];
    });
    const { uri } = checked.value;
    published.set(uri, diagnostics);
    for (const waiter of waiting.get(uri) ?? []) waiter.heard(diagnostics);
    waiting.delete(uri);
  });

  let initialized: Infer<typeof METHOD.initialize.result>;
  try {
    await engine.activate(roles);
    // LSP's members beside the protocol's: a server written with an LSP library may need them.
    const params: Infer<typeof METHOD.initialize.params> & { processId: null; rootUri: null } = {
      processId: null,
      rootUri: null,
      locale,
      capabilities: {
        experimental: { playground: { version: PROTOCOL_VERSION, kinds: [...PAGE_KINDS] } },
      },
    };
    initialized = await engine.initialize(params, timeoutMs);
  } catch (error) {
    await close();
    throw asTimeout(error, undefined);
  }

  let opened = 0;
  let version = 0;
  const run = async (
    output: string,
    given: RunOptions,
    call: (
      onItems: (items: Item[]) => void,
      limits: Pick<RunOptions, "timeoutMs" | "onStep">,
    ) => Promise<ProduceResult>,
  ): Promise<Produced> => {
    const { timeoutMs, onItems, onStep } = own(given);
    const items: Item[] = [];
    const result = await call(
      (streamed) => {
        items.push(...streamed);
        onItems?.(streamed);
      },
      { ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(onStep ? { onStep } : {}) },
    ).catch((error: unknown) => {
      throw asTimeout(error, output);
    });
    return { status: result.status, items: [...items, ...(result.items ?? [])] };
  };

  return Object.freeze({
    manifest,
    variant: engine.state.kind === "ready" ? engine.state.variant : (variant ?? 0),
    initialized,
    open: (text: string, given: { uri?: string } = {}) => {
      const uri =
        own(given).uri ?? `playground:///check/document-${++opened}${manifest.extensions[0] ?? ""}`;
      published.delete(uri);
      // Open or not as the engine's record says, which a `didClose` sent with `notify` updates.
      if (engine.text(uri) === undefined)
        engine.sync(METHOD.didOpen, {
          textDocument: {
            uri,
            languageId: manifest.languageId ?? manifest.id,
            version: ++version,
            text,
          },
        });
      else
        engine.sync(METHOD.didChange, {
          textDocument: { uri, version: ++version },
          contentChanges: [{ text }],
        });
      return uri;
    },
    diagnostics: (uri: string, given: { timeoutMs?: number } = {}) => {
      if (closed)
        return Promise.reject(
          new PlaygroundError("cancelled", "the package's workers were stopped"),
        );
      const now = published.get(uri);
      if (now) return Promise.resolve(now);
      const ms = own(given).timeoutMs ?? DIAGNOSTICS_MS;
      return new Promise<Diagnostic[]>((resolve, reject) => {
        const waiter: Waiter = {
          heard: (d) => {
            clearTimeout(timer);
            resolve(d);
          },
          fail: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        };
        const timer = setTimeout(() => {
          waiting.get(uri)?.delete(waiter);
          reject(
            new PlaygroundError("timeout", `no diagnostics for ${uri} within ${ms} ms`, { ms }),
          );
        }, ms);
        const set = waiting.get(uri) ?? new Set();
        set.add(waiter);
        waiting.set(uri, set);
      });
    },
    produce: (params: ProduceParams, given: RunOptions = {}) =>
      run(params.output, given, (onItems, limits) =>
        engine.produce(params, onItems, own(given).signal, limits),
      ),
    action: (params: ActionParams, given: RunOptions = {}) =>
      run(params.output, given, (onItems, limits) =>
        engine.action(params, onItems, own(given).signal, limits),
      ),
    request: (method: string, params?: unknown, given: { timeoutMs?: number } = {}) => {
      const { timeoutMs: ms } = own(given);
      return client
        .request(method, params, ms === undefined ? {} : { timeoutMs: ms })
        .result.catch((error: unknown) => {
          throw asTimeout(error, undefined);
        });
    },
    notify: (method: string, params?: unknown) => client.notify(method, params),
    onNotification: (method: string, handler: (params: unknown) => void) =>
      client.onNotification(method, handler),
    close,
  });
}
