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
import { asTimeout, Client, Engine, NODE_REQUIREMENTS, RpcError } from "../kernel/node.ts";
import { own } from "../protocol/freeze.ts";
import {
  type ActionParams,
  type Diagnostic,
  diagnostic,
  type DocumentContext,
  formatIssues,
  type Infer,
  type Item,
  localeTag,
  type Manifest,
  METHOD,
  manifestSchema,
  NO_CONTEXT,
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
  variantsAt,
} from "../protocol/index.ts";
import { array, boolean, number, object, oneOf, optional, string } from "../protocol/schema.ts";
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
   * declares `checking` (`variants[].features`, or `workers[].remote.features` for a worker with
   * no browser variant): `diagnostics()` then waits while the last `playground/checking` of the
   * document names ranges left.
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
   * Grows each time the workers stopped by themselves: a run past its limit, a crash. They start
   * again with nothing of what a run left in a session (docs/protocol.md §4.4).
   */
  readonly restarts: number;
  /**
   * Opens a document with `text` and returns its URI (by default a new one, with the package's
   * first extension). Under a URI already open here, it replaces the document's text. `context` is
   * what goes with the text (docs/protocol.md §4.2, D179), for a worker that names the feature
   * `documentContext`: the files beside the reader's code, and where that code is.
   */
  open(text: string, options?: { uri?: string; context?: DocumentContext }): string;
  /**
   * The diagnostics the server published for `uri` since it was last opened: those that came,
   * or the next. Rejects with a `PlaygroundError` `timeout` after `timeoutMs` (default 60 000),
   * `cancelled` once the package is closed.
   */
  diagnostics(uri: string, options?: { timeoutMs?: number }): Promise<Diagnostic[]>;
  /**
   * Whether the worker's last word on `uri` (`playground/checking`) names ranges it has still to
   * check: what `diagnostics()` waits for, where it waits for that (`features.checking`).
   */
  unchecked(uri: string): boolean;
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
  features: optional(
    object({ checking: optional(boolean()), input: optional(array(string())) }, { strict: true }),
  ),
});

/** One `diagnostics()` call that waits. */
interface Waiter {
  fail(error: unknown): void;
}

/** How long `diagnostics()` waits by default, in ms. */
const DIAGNOSTICS_MS = 60_000;

/**
 * Whether the variant at `index` declares that its workers say what they have still to check: a
 * worker's variant at `index`, or, for a worker with no browser variant, its remote's `features`.
 */
export const declaresChecking = (manifest: Pick<Manifest, "workers">, index: number): boolean =>
  variantsAt(manifest, index).some((v) => v?.features?.includes("checking") === true) ||
  manifest.workers.some(
    (w) => w.variants.length === 0 && w.remote?.features?.includes("checking") === true,
  );

/** One document's diagnostics, and whether the worker said it has ranges left to check. */
interface Checked<T> {
  version: number | undefined;
  latest: T | undefined;
  unchecked: boolean;
  readonly waiters: Set<(diagnostics: T) => void>;
}

/**
 * When a document's diagnostics are those of its whole text (D162): what `startPackage`'s
 * `diagnostics()` and the kit's diagnostics check wait for. The first published since the document
 * was opened counts, unless the worker said it has ranges left: a package that declares `checking`
 * (`variants[].features`, or a remote-only worker's `remote.features`), to a host that names it, holds the diagnostics back while the last
 * `playground/checking` of the document's version names ranges, and they are then the last
 * published, or the next (docs/protocol.md §5.2.1). A worker that sends no `playground/checking`
 * is judged on its first list. Without the declaration a `playground/checking` changes nothing:
 * the host did not name the feature. A server that checks a document in parts and says so is not
 * judged on the empty list of its first part.
 */
export class CheckedDiagnostics<T> {
  readonly #docs = new Map<string, Checked<T>>();
  readonly #declared: boolean;

  /** `declared`: the package says, and the host takes, what it has still to check. */
  constructor(declared: boolean) {
    this.#declared = declared;
  }

  #doc(uri: string): Checked<T> {
    let doc = this.#docs.get(uri);
    if (!doc) {
      doc = {
        version: undefined,
        latest: undefined,
        unchecked: false,
        waiters: new Set(),
      };
      this.#docs.set(uri, doc);
    }
    return doc;
  }

  #settle(doc: Checked<T>): void {
    const ready = this.#ready(doc);
    if (ready === undefined) return;
    for (const waiter of doc.waiters) waiter(ready);
    doc.waiters.clear();
  }

  #ready(doc: Checked<T>): T | undefined {
    return doc.unchecked ? undefined : doc.latest;
  }

  /** The document was opened or its text replaced, as `version`: what was heard of it is old. */
  opened(uri: string, version: number): void {
    const doc = this.#doc(uri);
    doc.version = version;
    doc.latest = undefined;
    doc.unchecked = false;
  }

  /** The server published `diagnostics` for `uri`. */
  published(uri: string, diagnostics: T): void {
    const doc = this.#doc(uri);
    doc.latest = diagnostics;
    this.#settle(doc);
  }

  /** A `playground/checking`; one of another version than the last opened is of other text. */
  checking(params: { textDocument: { uri: string; version?: number }; ranges: unknown[] }): void {
    if (!this.#declared) return;
    const doc = this.#doc(params.textDocument.uri);
    const { version } = params.textDocument;
    if (version !== undefined && doc.version !== undefined && version !== doc.version) return;
    doc.unchecked = params.ranges.length > 0;
    this.#settle(doc);
  }

  /** Whether the last `playground/checking` of `uri` named ranges left. */
  unchecked(uri: string): boolean {
    return this.#doc(uri).unchecked;
  }

  /** The diagnostics of `uri` if it is checked now. */
  now(uri: string): T | undefined {
    return this.#ready(this.#doc(uri));
  }

  /** Calls `heard` once `uri` is checked; returns what stops waiting. */
  wait(uri: string, heard: (diagnostics: T) => void): () => void {
    const doc = this.#doc(uri);
    const ready = this.#ready(doc);
    if (ready !== undefined) {
      heard(ready);
      return () => {};
    }
    doc.waiters.add(heard);
    return () => doc.waiters.delete(heard);
  }

  /** Stops every wait. */
  clear(): void {
    for (const doc of this.#docs.values()) doc.waiters.clear();
  }
}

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
  const { variant, roles = ROLES, locale = "en", timeoutMs, features } = given.value;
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
    // The workers are Node's worker threads: a variant's requirements are judged as they hold there.
    requirements: NODE_REQUIREMENTS,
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
  let restarts = 0;
  engine.onState(({ kind }) => {
    if (kind === "restarting" || kind === "failed") restarts++;
  });
  // Before the workers start, to answer a server's own requests (an unknown one with an error).
  const client = new Client(engine.channel);
  // Replaced once the variant is known: whether it says what it has still to check.
  let checked = new CheckedDiagnostics<Diagnostic[]>(false);
  const waiting = new Set<Waiter>();
  let closed = false;
  const close = async () => {
    closed = true;
    checked.clear();
    for (const waiter of waiting)
      waiter.fail(new PlaygroundError("cancelled", "the package's workers were stopped"));
    waiting.clear();
    client.close();
    engine.close();
    await launcher.stopped();
  };

  client.onNotification(METHOD.diagnostics.name, (said) => {
    const params = validate(METHOD.diagnostics.params, said);
    if (!params.ok) return;
    // Each that is no diagnostic is left out, as the page leaves it out.
    const diagnostics = (params.value.diagnostics ?? []).flatMap((d) => {
      const one = validate(diagnostic, d);
      return one.ok ? [one.value] : [];
    });
    checked.published(params.value.uri, diagnostics);
  });
  // The host's features, as a page serves them: served before `initialize`, which names them.
  const engineOwns = Object.freeze({});
  // This one only names the feature: each document has a handler of its own (`open`), since a
  // handler's rate holds messages back, and one document's must not hold back the first word on the next.
  if (features?.checking) engine.serve(METHOD.checking, () => {}, engineOwns);
  const heard = new Set<string>();
  const hear = (uri: string) => {
    if (!features?.checking || heard.has(uri)) return;
    heard.add(uri);
    engine.serve(METHOD.checking, (params) => checked.checking(params), { uri });
  };
  if (features?.input) {
    const lines = [...features.input];
    let next = 0;
    engine.serve(
      METHOD.input,
      () => {
        const line = lines[next++];
        return line === undefined ? { eof: true as const } : { text: line };
      },
      engineOwns,
    );
  }

  let initialized: Infer<typeof METHOD.initialize.result>;
  try {
    await engine.activate(roles);
    // LSP's members beside the protocol's: a server written with an LSP library may need them.
    const params: Infer<typeof METHOD.initialize.params> & { processId: null; rootUri: null } = {
      processId: null,
      rootUri: null,
      locale,
      capabilities: {
        experimental: {
          playground: {
            version: PROTOCOL_VERSION,
            kinds: [...PAGE_KINDS],
            ...(engine.hostFeatures().length > 0 ? { features: engine.hostFeatures() } : {}),
          },
        },
      },
    };
    if (engine.state.kind === "ready")
      checked = new CheckedDiagnostics(
        features?.checking === true && declaresChecking(manifest, engine.state.variant),
      );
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
        // An empty list says that the run begins (D180): its program printed nothing.
        if (streamed.length > 0) onItems?.(streamed);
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
    get restarts() {
      return restarts;
    },
    open: (text: string, given: { uri?: string; context?: DocumentContext } = {}) => {
      const { context = NO_CONTEXT } = own(given);
      const uri =
        own(given).uri ?? `playground:///check/document-${++opened}${manifest.extensions[0] ?? ""}`;
      const now = ++version;
      checked.opened(uri, now);
      hear(uri);
      // Open or not as the engine's record says, which a `didClose` sent with `notify` updates.
      const textDocument = { uri, version: now };
      if (engine.text(uri) === undefined) {
        const languageId = manifest.languageId ?? manifest.id;
        const params = { textDocument: { ...textDocument, languageId, text } };
        engine.sync(METHOD.didOpen, params, undefined, context);
      } else {
        const params = { textDocument, contentChanges: [{ text }] };
        engine.sync(METHOD.didChange, params, undefined, context);
      }
      return uri;
    },
    diagnostics: (uri: string, given: { timeoutMs?: number } = {}) => {
      if (closed)
        return Promise.reject(
          new PlaygroundError("cancelled", "the package's workers were stopped"),
        );
      const now = checked.now(uri);
      if (now) return Promise.resolve(now);
      const ms = own(given).timeoutMs ?? DIAGNOSTICS_MS;
      return new Promise<Diagnostic[]>((resolve, reject) => {
        // Bound before `wait` can call back, which it does only once the document is checked.
        let stop = () => {};
        const end = () => {
          clearTimeout(timer);
          stop();
          waiting.delete(waiter);
        };
        const waiter: Waiter = {
          fail: (error) => {
            end();
            reject(error);
          },
        };
        const timer = setTimeout(() => {
          end();
          const why = checked.unchecked(uri)
            ? "the worker said it had ranges left to check, and never that none were left"
            : "none published";
          reject(
            new PlaygroundError("timeout", `no diagnostics for ${uri} within ${ms} ms: ${why}`, {
              ms,
            }),
          );
        }, ms);
        stop = checked.wait(uri, (d) => {
          end();
          resolve(d);
        });
        waiting.add(waiter);
      });
    },
    unchecked: (uri: string) => checked.unchecked(uri),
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
