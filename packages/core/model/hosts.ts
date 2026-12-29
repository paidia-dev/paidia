/**
 * What the model gives a feature (docs/plan.md D117, D137): `use()` and `feature()`, the
 * `FeatureHost` every feature gets, and the core's port for a feature of its own table
 * (`./core-port.ts`). Each member of the host registers on a set the model reads: a hook on
 * the set of its kind (`HostsState.hooks`), a part of the document a contribution, a code
 * listener a listener.
 *
 * Every function a feature hands its host is called through one guard (`guard`, D229): what it throws is
 * reported with the feature's name, and the model goes on as if it had given nothing. An `install` that
 * throws leaves nothing behind.
 */

import type { StatesSource } from "../../data/states.ts";
import type { AutorunFacts, By, Connection } from "../../kernel/index.ts";
import { freeze, own } from "../../protocol/freeze.ts";
import { METHOD, type Method, PlaygroundError, type WorkerMethod } from "../../protocol/index.ts";
import {
  type CanvasRun,
  type CanvasServing,
  type CoreFeature,
  type CorePort,
  type CoreStartQuestion,
  isCoreFeature,
  type RemoteLink,
  type RemoteNow,
  type ServerClient,
  type WorkState,
} from "./core-port.ts";
import {
  applyChanges,
  composedDocument,
  contributed,
  fallbackText,
  loadStored,
  makeWhy,
  prefixSoon,
  reopen,
  replaceForReader,
  trackText,
} from "./document.ts";
import { editorPartsChanged, linesPartsChanged, linesReady, readOnly } from "./editor-attach.ts";
import { missed } from "./again.ts";
import { asError, disposedError } from "./errors.ts";
import { forwarded, type PlaygroundEvents } from "./events.ts";
import type {
  EditorPart,
  Feature,
  FeatureApis,
  FeatureHost,
  ChangedOptions,
  Disposer,
  ResetUndo,
  RunInputs,
  RunRequest,
  RunServeContext,
  Trigger,
} from "./feature.ts";
import {
  type FeatureWhen,
  lackedFeatures,
  type Placement,
  type LoadableFeature,
} from "../features/table.ts";
import type { OpenedStep } from "../opened.ts";
import { checkFeatures } from "../options.ts";
import { because, report, tell } from "../tell.ts";
import {
  asksBy,
  followTyping,
  invalidate,
  heldNow,
  ran,
  changeArgs,
  renew,
  run,
  scheduleLive,
  seed,
  sessionName,
} from "./outputs.ts";
import type { Parts } from "./parts.ts";
import {
  activateFor,
  asksServer,
  connect,
  takeHeadless,
  hasLanguageServer,
  isTurned,
  placed,
  placeEngine,
  nameHost,
  preload,
  mayGo,
  remoteNow,
  sessionIs,
  syncForCheck,
  syncHeadless,
  turn,
} from "./session.ts";
import { featureSlice, refresh, touched } from "./state.ts";
import type { PlaygroundOptions, RemoteState } from "./types.ts";

/** A model's features: the rows it loads them from, what is installed, what follows the engine. */
export class HostsState {
  /** The rows by name: the core's table and the site's features, from the facade; none for `createModel()`. */
  readonly rows: ReadonlyMap<string, LoadableFeature>;
  /** The rows whose condition threw or whose feature did not install: not asked again. */
  readonly failed = new Set<string>();
  /** The rows whose files did not load: asked for again at the reader's next turn (`again.ts`). */
  readonly missed = new Set<string>();
  readonly features = new Map<string, unknown>();
  /** The features whose installation is under way, each needed by the one before it. */
  readonly installing: string[] = [];
  readonly loading = new Map<string, Promise<unknown>>();
  readonly disposers: (() => void)[] = [];
  /** The model ran, was activated or attached: from then on it has each feature its options ask for (`begin`). */
  begun = false;
  /** The states a build published for the code as the page has it (`Model.publish`, D199). */
  published: { source: StatesSource; code: string } | undefined;
  /** The features' hooks (`FeatureHost`), each kind in a set of its own, asked in the order they came. */
  readonly hooks = {
    /** The engine is ready, or a run or `activate()` is about to use it (`engine.onReady`). */
    ready: new Set<() => void | Promise<void>>(),
    /** A connection became the model's, the first or after a move (`engine.on`). */
    bind: new Set<(conn: Connection) => void>(),
    /** The connection is about to close for one to another engine (`CorePort.onMove`). */
    leave: new Set<() => void>(),
    /** The outputs' worker sleeps on the remote: what it remembered is gone (`CorePort.onSlept`). */
    slept: new Set<() => void>(),
    /** A start about to happen, which a hook may hold back (`hold`). */
    hold: new Set<(start: CoreStartQuestion) => boolean>(),
    /**
     * A run is about to start; it waits for each (`run.beforeRun`). `check` throws once the run is not to
     * be, and `signal` ends the wait (`CorePort.beforeRun`).
     */
    beforeRun: new Set<
      (
        kind: "reader" | "site" | "auto",
        check: () => void,
        signal: AbortSignal,
      ) => void | Promise<void>
    >(),
    /** What a run is given up front (`run.inputs`). */
    inputs: new Set<(output: string, given: RunInputs, trigger: Trigger) => RunInputs>(),
    /** Another text, or another program, is open (`CorePort.onOpened`). */
    opened: new Set<(step?: OpenedStep) => void>(),
    /** `update()` was called with these options (`CorePort.onNamed`). */
    named: new Set<(names: ReadonlySet<string>) => void>(),
    /** `update()` changed options (`onOptions`). */
    options: new Set<(changed: ChangedOptions) => void>(),
    /** The playground was reset (`onReset`). */
    reset: new Set<() => ResetUndo | Promise<ResetUndo>>(),
  };
  /** The features' parts of the editor (`host.editor.part`), each with its feature's name. */
  readonly editorParts = new Map<EditorPart, string>();
  /** The states the features declare (`host.state`), by name. */
  readonly states = new Map<string, () => boolean>();
  /** Who hears every event the model dispatches (`model.onEvent`). */
  readonly listeners = new Set<(event: CustomEvent) => void>();
  /** The rows the features serve (`host.engine.on`): one handler per row. */
  readonly served = new Set<Method>();
  /** The requests the features answer during a run (`host.run.serve`), each row's handler. */
  readonly runServed = new Map<
    RunRequest<unknown, unknown>,
    (params: unknown, context: RunServeContext) => unknown
  >();
  /** The feature that asks the reader before code goes to the site's remote: the `remote` part of the state it gives (`CorePort.remote`). */
  remote: ((now: RemoteNow | undefined) => RemoteState | undefined) | undefined;
  /** What features say of the reader's work (`CorePort.says`). */
  readonly work = new Set<() => WorkState>();
  /** The feature that holds the language server's session (`CorePort.server`). */
  server: ServerClient | undefined;
  /** The feature that shows what a run draws (`CorePort.canvas`). */
  canvas: ((run: CanvasRun) => CanvasServing) | undefined;

  constructor(rows: readonly LoadableFeature[] = []) {
    this.rows = new Map(rows.map((row) => [row.name, row]));
  }
}

/**
 * A built-in state's name: a lower-case CSS identifier, words joined by single hyphens
 * (`:state(server-ready)`). A site's state is `<vendor>--<name>`, its feature's vendor (the
 * name before the dot) and two hyphens, which no built-in name has (`:state(acme--graded)`).
 */
const STATE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Whether a feature may hold the state `name`: a built-in one a plain name, a site's one with its vendor. */
function stateName(feature: string, own: boolean, name: string): boolean {
  if (own) return STATE_NAME.test(name);
  const vendor = feature.slice(0, feature.indexOf("."));
  return (
    name.startsWith(`${vendor}--`) &&
    STATE_NAME.test(vendor) &&
    STATE_NAME.test(name.slice(vendor.length + 2))
  );
}

export function use<Api>(me: Parts, feature: Feature<Api>): Api {
  const builtIn = isCoreFeature(feature);
  // Each member read once (a built-in feature is frozen where the core made it): a feature that
  // renames itself in `install`, or a getter that answers twice, is kept under the name it came
  // with, never a built-in one's (D137).
  const { name, needs, install } = feature;
  if (me.hosts.features.has(name)) return me.hosts.features.get(name) as Api;
  if (me.disposed) throw disposedError();
  if (!builtIn && (typeof name !== "string" || !name.includes(".")))
    throw new TypeError(
      `A feature of a third party has a dot in its name, like "acme.grader": "${String(name)}"`,
    );
  const { installing } = me.hosts;
  if (installing.includes(name))
    throw new TypeError(
      `features that need each other: ${[...installing.slice(installing.indexOf(name)), name].map((n) => `"${n}"`).join(" needs ")}`,
    );
  installing.push(name);
  // What it registers, so that an `install` that throws leaves the model as it was.
  const registered: Disposer[] = [];
  try {
    for (const need of needs ?? []) me.model.use(need);
    const host = hostFor(me, name, builtIn, registered);
    // A built-in feature's API is frozen: no script of the page patches what another reads (D137).
    const api = builtIn
      ? Object.freeze(
          (install as CoreFeature<Api>["install"]).call(feature, host, port(me, name, registered)),
        )
      : install.call(feature, host);
    me.hosts.features.set(name, api);
    return api;
  } catch (error) {
    tell(registered.reverse());
    throw error;
  } finally {
    installing.pop();
  }
}

/** What the feature `name` threw where nobody waits for it, reported with its name and what it was doing. */
function failed(name: string, what: string, error: unknown): Error {
  const failure = because(`the feature "${name}" ${what}`, error);
  report(failure);
  return failure;
}

/**
 * A function that the feature `name` handed its host as `member`. What it throws is reported, with the
 * feature's name, and the caller goes on as if it had given nothing.
 */
const guard =
  <A extends readonly unknown[], R>(name: string, member: string, run: (...args: A) => R) =>
  (...args: A): R | undefined => {
    try {
      return run(...args);
    } catch (error) {
      failed(name, `failed in ${member}`, error);
      return undefined;
    }
  };

/** `guard` for one whose promise is waited for: a rejection is what it threw too. */
const guardAsync = <A extends readonly unknown[], R>(
  name: string,
  member: string,
  run: (...args: A) => R | Promise<R>,
): ((...args: A) => R | undefined | Promise<R | undefined>) => {
  const begin = guard(name, member, run);
  return (...args) => {
    const given = begin(...args);
    return given instanceof Promise
      ? given.catch((error: unknown) => {
          failed(name, `failed in ${member}`, error);
          return undefined;
        })
      : given;
  };
};

/**
 * `guard` for a question, which the model asks again at every change: one that throws is reported once until
 * it has answered again, and `instead` makes the answer of what was reported.
 */
const guardQuestion = <A extends readonly unknown[], R>(
  name: string,
  member: string,
  ask: (...args: A) => R,
  instead: (failure: Error) => R,
): ((...args: A) => R) => {
  let last: { said: string; failure: Error } | undefined;
  return (...args) => {
    try {
      const answer = ask(...args);
      last = undefined;
      return answer;
    } catch (error) {
      const said = String(error);
      if (last?.said !== said) last = { said, failure: failed(name, `failed in ${member}`, error) };
      return instead(last.failure);
    }
  };
};

/**
 * The API of the feature `name`: at once if it is installed; a built-in one is loaded by its
 * row of the core's table. A site's feature (a name with a dot) is the one `use()` installed:
 * once what is loading is in, a name nobody installed rejects with a `TypeError`.
 */
export function feature<N extends keyof FeatureApis>(me: Parts, name: N): Promise<FeatureApis[N]> {
  if (me.disposed) return Promise.reject(disposedError());
  if (me.hosts.features.has(name))
    return Promise.resolve(me.hosts.features.get(name) as FeatureApis[N]);
  let loading = me.hosts.loading.get(name);
  if (!loading) {
    const row = me.hosts.rows.get(name);
    if (!row) {
      if (name.includes("."))
        return installed(me).then(() => {
          if (me.hosts.features.has(name)) return me.hosts.features.get(name) as FeatureApis[N];
          throw new TypeError(`no feature "${name}" is installed: use(feature) installs it`);
        });
      return Promise.reject(
        new TypeError(
          `no loader for the feature "${name}": a model made by createModel() takes the feature you import, use(feature)`,
        ),
      );
    }
    const files = row.load().catch((error: unknown) => {
      if (!me.disposed) me.hosts.missed.add(name);
      throw error;
    });
    loading = files.then(async (loaded) => {
      me.hosts.missed.delete(name);
      const api = me.model.use(loaded);
      // One the page declares, in before the code is drawn, draws on it from the first frame (D182).
      if (row.when.option && !me.attach.host) await linesReady(me);
      return api;
    });
    me.hosts.loading.set(name, loading);
    const done = () => me.hosts.loading.delete(name);
    loading.then(done, done);
  }
  return loading as Promise<FeatureApis[N]>;
}

/**
 * Loads each feature whose row's condition holds now (`features/table.ts`): asked when the model
 * is made, after `update()` and `edit()`, when the connection is made and when the engine is
 * ready. A row whose condition threw, or whose feature did not install, is reported and not asked
 * again; one whose file did not load waits for the reader's next turn (`askFeatures`). `feature(name)`
 * tries either. Resolves when those are in.
 */
export async function loadWanted(me: Parts): Promise<void> {
  // The options changed (`update()`): the parts' `lines` follow `disable` on a rung with no editor
  // to make again (D152).
  linesPartsChanged(me);
  if (me.disposed || me.hosts.rows.size === 0) return;
  const options = featureOptions(me);
  const conn = me.session.conn;
  const variant = conn?.package.download.variant ?? 0;
  const placement: Placement | undefined = conn && {
    remote: conn.remote.facts !== undefined,
    variant,
    lacks: lackedFeatures(conn.package.manifest, variant),
  };
  // A row's own conditions only: nothing on `Object.prototype` is one.
  const asked = (row: FeatureWhen): boolean => {
    const when: FeatureWhen = own(row);
    return (
      when.option?.(options) === true ||
      (conn !== undefined && when.manifest?.(conn.package.manifest, options) === true) ||
      (placement !== undefined && when.placement?.(placement, options) === true)
    );
  };
  const loads: Promise<unknown>[] = [];
  const { features, loading, failed: gone, missed: away } = me.hosts;
  for (const row of me.hosts.rows.values()) {
    if (features.has(row.name) || loading.has(row.name)) continue;
    if (gone.has(row.name) || away.has(row.name)) continue;
    let wanted = false;
    try {
      wanted = asked(row.when);
    } catch (error) {
      gone.add(row.name);
      failed(row.name, "failed in when", error);
    }
    if (wanted) loads.push(brought(me, row.name as keyof FeatureApis));
    // Whether it came shows when it is wanted: it is asked for again then.
    else if (!conn && row.ahead?.(options)) row.load().catch(() => {});
  }
  await Promise.all(loads);
}

/**
 * Loads and installs a feature that nobody called for by name: one that fails is reported, once, and one
 * whose file did not load is asked for again.
 */
export async function brought(me: Parts, name: keyof FeatureApis): Promise<void> {
  try {
    await feature(me, name);
  } catch (error) {
    // A playground that went meanwhile takes no feature.
    if (me.disposed) return;
    const { failed: gone, missed: away } = me.hosts;
    if (away.has(name)) {
      const { said } = me.again;
      const text = `${name}: ${String(error)}`;
      if (!said.has(text)) failed(name, "did not load", error);
      said.add(text);
      missed(me);
      refresh(me, true);
      return;
    }
    if (!gone.has(name)) failed(name, "was not installed", error);
    gone.add(name);
    refresh(me, true);
  }
}

/**
 * Asks again for the features whose files did not load (`again.ts`), but for an autorun, which would
 * run code that nobody asked for then. What a store or a link holds is looked up once its feature is
 * in, and a run waits for it as at the first load (`loaded`); then the language server connects.
 */
export function askFeatures(me: Parts): void {
  const { missed: away, failed: gone } = me.hosts;
  if (away.delete("autorun")) gone.add("autorun");
  if (away.size === 0) return;
  const server = away.has("lsp");
  away.clear();
  const { sources, loaded } = me.document;
  const { size } = sources;
  me.document.loaded = loadWanted(me).then(async () => {
    await loaded;
    if (me.disposed) return;
    if (sources.size > size) await loadStored(me);
    const { conn } = me.session;
    if (server && conn?.state.kind === "ready") void connect(me, conn).catch(() => {});
  });
}

/**
 * Tells the features which options `update()` changed, at once; one that comes for the change, or was
 * on its way, as soon as it is in.
 */
export async function optionsChanged(me: Parts, changed: ChangedOptions): Promise<void> {
  const told = new Set<unknown>();
  const tell = () => {
    for (const hook of me.disposed ? [] : [...me.hosts.hooks.options]) {
      if (told.has(hook)) continue;
      told.add(hook);
      hook(new Set(changed));
    }
  };
  const loads = loadWanted(me);
  if (changed.size === 0) return loads;
  tell();
  await loads;
  await installed(me);
  tell();
}

/**
 * A model with no table has the features its `use()` installed: a `TypeError` for an option of
 * `options` that asks for another (D220). With a table, the options load their features.
 */
export function hasFeatures(me: Parts, options: Parameters<typeof checkFeatures>[0]): void {
  if (me.hosts.rows.size === 0) checkFeatures(options, (name) => me.hosts.features.has(name));
}

/** The first run, activation or attachment: by now the page has installed what its options need. */
export function begin(me: Parts): void {
  if (me.hosts.begun) return;
  hasFeatures(me, me.options);
  me.hosts.begun = true;
}

/** The features this model started loading are in: a run and an editor wait for them. */
export async function installed(me: Parts): Promise<void> {
  while (me.hosts.loading.size > 0)
    await Promise.all([...me.hosts.loading.values()]).catch(() => undefined);
}

/**
 * The playground's options as a feature reads them: a frozen copy of its own keys, made at each
 * call, so no write (`update()`, `openKey()`) leaves one behind.
 */
export function featureOptions(me: Parts): Readonly<PlaygroundOptions> {
  return Object.freeze(own(me.options));
}

/**
 * What is wrong with keeping the reader's work: what features say of it, and what a row says of a feature that
 * did not load (`missed`). Nothing where nobody can edit the code: there is no work, and `share` and `storage` are ignored.
 */
export function workState(me: Parts): WorkState {
  if (me.disposed || readOnly(me)) return {};
  const said: WorkState = {};
  for (const name of [...me.hosts.failed, ...me.hosts.missed]) {
    const row = me.hosts.features.has(name) ? undefined : me.hosts.rows.get(name);
    const options = featureOptions(me);
    if (row?.missed && row.when.option?.(options)) Object.assign(said, row.missed(options));
  }
  // The feature that has its parts did not come, or this model has none (D263).
  const { features, loading } = me.hosts;
  const away = !features.has("examples") && !loading.has("examples");
  if (away && me.document.opened.example !== undefined)
    Object.assign(said, { exampleFailed: true });
  for (const part of me.hosts.work) Object.assign(said, part());
  return said;
}

/** The states the features hold now, by their `holds()`. */
export function featureStates(me: Parts): string[] {
  const held: string[] = [];
  for (const [name, holds] of me.hosts.states) if (holds()) held.push(name);
  return held;
}

/**
 * The events the model made (`dispatch`), each until `onEvent`'s listeners heard it: no other
 * script, not a feature through `host.model`, makes one they hear as the framework's.
 */
const made = new WeakSet<Event>();

/** Dispatches an event the model or a feature (`emit`) made, which `onEvent`'s listeners hear. */
export function dispatch(me: Parts, event: CustomEvent): boolean {
  made.add(event);
  return me.model.dispatchEvent(event);
}

/** Hands an event the model made to `onEvent`'s listeners. */
export function heard(me: Parts, event: Event): void {
  if (!made.delete(event) || !(event instanceof CustomEvent) || !forwarded(event.type)) return;
  tell(me.hosts.listeners, event);
}

/** A feature's part of the document changed: what follows the document follows it. */
function documentMoved(me: Parts): void {
  // A press before the change admits nothing of it (D115).
  trackText(me);
  placeEngine(me);
  scheduleLive(me);
  void syncHeadless(me).catch(() => {});
  prefixSoon(me);
  touched(me, true);
}

/** The rows of METHOD, for what `run.serve()` takes. */
const ROWS: ReadonlySet<Method> = new Set(Object.values(METHOD));

/** A worker's request of the table, valid during a run, of a feature the host names (D145). */
const runRequest = (row: Method): boolean =>
  ROWS.has(row) &&
  row.from === "worker" &&
  row.kind === "request" &&
  !row.hands &&
  row.during?.includes(METHOD.produce.name) === true &&
  row.feature?.side === "host";

/**
 * While a feature serves a worker's request during runs, the row's feature is named at `initialize`
 * too: on each connection that `may` serve it, a handler that refuses a request no run of this playground
 * binds, with an error and never with text. Each run binds its own (`outputs.ts`).
 */
function refuses<P, R>(
  me: Parts,
  name: string,
  row: WorkerMethod<P, R>,
  may: (conn: Connection) => boolean,
): () => void {
  let stop: (() => void) | undefined;
  const bind = (conn: Connection) => {
    stop?.();
    stop = undefined;
    if (!may(conn)) return;
    try {
      stop = conn.on(row, () => {
        throw new Error(`${row.name}: no run of this playground waits for it`);
      });
    } catch (error) {
      failed(name, `cannot serve ${row.name}`, error);
    }
  };
  const unhook = hook(me.hosts.hooks.bind, bind);
  if (me.session.conn) bind(me.session.conn);
  return () => {
    unhook();
    stop?.();
    stop = undefined;
  };
}

/** Adds a hook to its set, as an entry of its own: the disposer takes out this one alone. */
function hook<F>(set: Set<F>, entry: F): () => void {
  set.add(entry);
  return () => void set.delete(entry);
}

/** `key` of `object` if the object has it itself, never what it inherits. */
function ownKey<T extends object, K extends keyof T>(object: T, key: K): T[K] | undefined {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/** A feature's parameters with the playground's own document named. */
function named(row: Method, params: unknown, conn: Connection): unknown {
  if (!row.document || typeof params !== "object" || params === null) return params;
  const { textDocument } = params as { textDocument?: object };
  return { ...params, textDocument: { ...textDocument, uri: conn.uri } };
}

/** The host of the feature `featureName`; `registered` gets what takes back each thing it registers. */
function hostFor(
  me: Parts,
  featureName: string,
  own: boolean,
  registered: Disposer[],
): FeatureHost {
  const { hooks } = me.hosts;
  const keep = (off: Disposer): Disposer => {
    registered.push(off);
    return off;
  };
  return {
    model: me.model,
    options: () => featureOptions(me),
    package: () => {
      const conn = me.session.conn;
      if (!conn) return undefined;
      const facts = conn.package;
      return Object.freeze({
        // Frozen to its leaves at load (D141): the kernel's own, which no feature can change.
        manifest: facts.manifest,
        base: new URL(facts.base),
        variant: facts.download.variant,
        negotiated: freeze(conn.negotiated),
      });
    },
    slice: (initial, derive) =>
      featureSlice(
        me,
        { name: featureName, own },
        initial,
        derive && guardQuestion(featureName, "slice", derive, () => ({})),
        registered,
      ),
    document: {
      contribute: (get) => {
        // Without the part the document is another: a run refuses with what it threw.
        const parts = guardQuestion(featureName, "document.contribute", get, (failure) => ({
          error: asError(failure),
        }));
        // A part placed after the engine may be foreign: the engine is placed again (D105).
        me.document.contributions.add(parts);
        documentMoved(me);
        const remove = keep(() => {
          if (me.document.contributions.delete(parts)) documentMoved(me);
        });
        return { invalidate: () => documentMoved(me), remove };
      },
      onCode: (listener) =>
        keep(hook(me.document.codeListeners, guard(featureName, "document.onCode", listener))),
      composed: () => composedDocument(me),
      told: () => me.session.told,
    },
    run: {
      // A run waits for this one and fails with it, so it is the run that says what it threw. A
      // `PlaygroundError` is the feature's own word for the run.
      beforeRun: (before) =>
        keep(
          hook(hooks.beforeRun, async (kind) => {
            try {
              await before(kind);
            } catch (error) {
              if (error instanceof PlaygroundError) throw error;
              throw because(`the feature "${featureName}" failed in run.beforeRun`, error);
            }
          }),
        ),
      inputs: (give) => keep(hook(hooks.inputs, guard(featureName, "run.inputs", give))),
      serve: (row, handler) => {
        const its = row as RunRequest<unknown, unknown>;
        if (!runRequest(its))
          throw new TypeError(
            `${String(its?.name)}: not a worker's request of METHOD valid during playground/produce, of a feature the host names`,
          );
        if (me.hosts.runServed.has(its))
          throw new TypeError(`${its.name} is served already: one handler per row`);
        me.hosts.runServed.set(
          its,
          handler as (params: unknown, context: RunServeContext) => unknown,
        );
        const stop = refuses(me, featureName, its, () => true);
        return keep(() => {
          stop();
          me.hosts.runServed.delete(its);
        });
      },
      session: () => sessionName(me),
    },
    outputs: {
      invalidate: (ids) => invalidate(me, ids),
    },
    // A site's feature is told the kind of the start alone: the event or the kernel's token is no
    // feature's to keep or pass on (D123); the core's own get it through `CorePort.hold`. One that throws
    // holds the start back: it may have been about to.
    hold: (question) => {
      const ask = guardQuestion(featureName, "hold", question, () => true);
      return keep(hook(hooks.hold, ({ kind, check }) => ask(Object.freeze({ kind, check }))));
    },
    editor: {
      part: (part) => {
        me.hosts.editorParts.set(part, featureName);
        editorPartsChanged(me);
        return keep(() => {
          if (me.hosts.editorParts.delete(part)) editorPartsChanged(me);
        });
      },
    },
    engine: {
      call: async (row, params, options = {}) => {
        if ((row as Method).admits === "run")
          throw new TypeError(`${row.name} runs the document: model.run() asks for an output`);
        // Own keys by name: what else the object carries (a `why`, a `during`) or inherits is not passed on.
        const by = ownKey(options, "by");
        const signal = ownKey(options, "signal");
        const timeoutMs = ownKey(options, "timeoutMs");
        await me.session.ready;
        const conn = await placed(me);
        if (me.disposed || !conn) throw new Error(`${row.name}: the playground was disposed`);
        return conn.call(row, named(row, params, conn) as never, {
          why: makeWhy(me, by ?? "site"),
          // Who names the event asks for the reader (D208): Step, not a hover.
          ...(by === undefined ? {} : { anew: true }),
          ...(signal === undefined ? {} : { signal }),
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
        });
      },
      tell: (row, params) => {
        const conn = me.session.conn;
        if (conn) conn.tell(row, named(row, params, conn) as never);
      },
      on: (row, handler) => {
        if ((row as Method).during)
          throw new TypeError(
            `${row.name} is valid only during a request: run.serve() answers it for a run`,
          );
        if (me.hosts.served.has(row))
          throw new TypeError(`${row.name} is served already: one handler per row`);
        me.hosts.served.add(row);
        let stop: (() => void) | undefined;
        const serve = (conn: Connection) => {
          stop?.();
          try {
            stop = conn.on(row, handler);
          } catch (error) {
            // One feature's row the model serves already is that feature's fault, not the start's.
            stop = undefined;
            failed(featureName, `cannot serve ${row.name}`, error);
          }
        };
        const unhook = hook(hooks.bind, serve);
        if (me.session.conn) serve(me.session.conn);
        return keep(() => {
          unhook();
          stop?.();
          stop = undefined;
          me.hosts.served.delete(row);
        });
      },
      onReady: (ready) => keep(hook(hooks.ready, guardAsync(featureName, "engine.onReady", ready))),
    },
    emit: (name, detail, init = {}) =>
      emit(me, own, name, detail, ownKey(init, "cancelable") === true),
    state: (name, holds) => {
      if (me.disposed) throw new Error(`state(${name}): the playground was disposed`);
      if (!stateName(featureName, own, name))
        throw new TypeError(
          own
            ? `a state is a lower-case CSS identifier: "${name}"`
            : `a site's state is its vendor, two hyphens and a lower-case name, like "acme--graded": "${name}"`,
        );
      if (me.hosts.states.has(name)) throw new TypeError(`the state "${name}" is held already`);
      const held = guardQuestion(featureName, "state", holds, () => false);
      me.hosts.states.set(name, held);
      refresh(me, true);
      return keep(() => {
        if (me.hosts.states.get(name) !== held) return;
        me.hosts.states.delete(name);
        refresh(me, true);
      });
    },
    onOptions: (listener) => keep(hook(hooks.options, guard(featureName, "onOptions", listener))),
    onReset: (reset) => {
      const ask = guardAsync(featureName, "onReset", reset);
      // What it gives puts back what it took away, and is its function too.
      const undo = (given: ResetUndo) =>
        typeof given === "function"
          ? guardAsync(featureName, "the function that onReset gave", given)
          : undefined;
      return keep(
        hook(hooks.reset, () => {
          const given = ask();
          return given instanceof Promise ? given.then(undo) : undo(given);
        }),
      );
    },
    // The feature's life ends here too if its `install` throws after this.
    onDispose: (run) => {
      const end = guard(featureName, "onDispose", run);
      me.hosts.disposers.push(end);
      registered.push(() => {
        me.hosts.disposers.splice(me.hosts.disposers.indexOf(end), 1);
        end();
      });
    },
  };
}

/**
 * Dispatches a feature's event on the model, where `onEvent`'s listeners hear it. A built-in
 * feature's name starts with `playground-`; a third party's has a dot and does not, so it never
 * passes for the framework's own.
 */
function emit<K extends keyof PlaygroundEvents>(
  me: Parts,
  own: boolean,
  name: K,
  detail: PlaygroundEvents[K],
  cancelable: boolean,
): boolean {
  const framework = typeof name === "string" && name.startsWith("playground-");
  if (typeof name !== "string" || (own ? !framework : framework || !name.includes(".")))
    throw new TypeError(
      own
        ? `a built-in feature's event is named playground-…: "${String(name)}"`
        : `a feature's event has a dot in its name, like "acme.graded": "${String(name)}"`,
    );
  return dispatch(me, new CustomEvent(name, { detail, cancelable }));
}

/** The core's port (`./core-port.ts`): only a feature of the core's own table gets it. */
function port(me: Parts, name: string, registered: Disposer[]): CorePort {
  const keep = (off: Disposer): Disposer => {
    registered.push(off);
    return off;
  };
  return {
    source: (source) => keep(hook(me.document.sources, source)),
    loadStored: (...given) => loadStored(me, ...given),
    fallback: (...given) => fallbackText(me, ...given),
    edited: () => me.document.byEdit,
    replace: (...given) => replaceForReader(me, ...given),
    opened: () => me.document.opened,
    reopen: (opened) => reopen(me, opened),
    onOpened: (listener) => void keep(hook(me.hosts.hooks.opened, listener)),
    edit: (insert, step) =>
      applyChanges(
        me,
        [{ from: 0, to: me.model.code.length, insert }],
        { provenance: "reader" },
        step,
      ),
    openKept: async (...given) =>
      [...me.document.sources].find((source) => source.open)?.open?.(...given),
    onNamed: (listener) => void keep(hook(me.hosts.hooks.named, listener)),
    says: (part) => {
      keep(hook(me.hosts.work, part));
      return () => refresh(me, true);
    },
    remote: (state) => {
      if (me.hosts.remote)
        throw new TypeError("a feature asks for the remote already: one per model");
      me.hosts.remote = state;
      registered.push(() => {
        me.hosts.remote = undefined;
      });
      refresh(me, true);
      return Object.freeze<RemoteLink>({
        now: () => remoteNow(me),
        allow: (by, check) => {
          const allowed = me.session.conn?.remote.allow(by, check) === true;
          if (allowed) refresh(me, true);
          return allowed;
        },
        decline: () => me.session.conn?.remote.decline(),
        names: (element, question) => nameHost(me, element, question),
        changed: () => refresh(me, true),
      });
    },
    autorun: async (original) => {
      // The first attempt's: the package is asked for once the features are in, and a later attempt enlists nothing (D247).
      await me.session.ready;
      const gate = await me.session.conn?.autorun();
      if (!gate) return undefined;
      const facts = (): AutorunFacts => {
        const { before, after, files } = contributed(me);
        return {
          text: me.model.code,
          original,
          // Every part counts, wherever it sits: a part that does not say is foreign (D152).
          provenances: [
            ...[...before, ...after, ...files].map((part) => part.provenance ?? "foreign"),
            me.document.provenance,
          ],
        };
      };
      return Object.freeze({
        permits: () => gate.permits(facts()),
        enlist: (near: Element, start: (by: By) => Promise<unknown>) =>
          gate.enlist({ near, facts, start }),
      });
    },
    server: (client) => {
      if (me.hosts.server)
        throw new TypeError("a feature holds the language server's session already: one per model");
      me.hosts.server = client;
      registered.push(() => {
        me.hosts.server = undefined;
      });
      return Object.freeze({
        wanted: () => {
          const l = me.session.conn;
          return l !== undefined && hasLanguageServer(me, l) && asksServer(me);
        },
        asked: () => turn(me),
        state: (next: "off" | "starting" | "ready" | "failed", error?: unknown) => {
          sessionIs(me, next);
          if (next === "failed" && error !== undefined) me.session.engineError ??= asError(error);
          refresh(me, true);
        },
        takeHeadless: () => takeHeadless(me),
        foreign: () => me.session.conn?.foreign === true,
      });
    },
    sync: (by) => syncForCheck(me, by),
    engineId: () => me.session.conn?.engineId,
    mayGo: (role) => mayGo(me, role),
    turned: () => isTurned(me),
    shows: (by = "site") => me.session.conn?.admission.shows(by) ?? by,
    prepare: (stage) => preload(me, stage),
    onMove: (leave, arrive) => {
      const come = guard(name, "onMove", arrive);
      const offs = [
        hook(me.hosts.hooks.leave, guard(name, "onMove", leave)),
        hook(me.hosts.hooks.bind, () => come()),
      ];
      if (me.session.conn && !me.session.placing) come();
      return keep(() => tell(offs));
    },
    onSlept: (handler) => keep(hook(me.hosts.hooks.slept, guard(name, "onSlept", handler))),
    published: () => me.hosts.published,
    seedAt: (snapshots) => seed(me, snapshots, false),
    renew: (output, reset) => renew(me, output, reset),
    params: (given, chosen) => {
      Object.assign(me.outputs, { given, chosen });
      return keep(() => {
        Object.assign(me.outputs, { given: undefined, chosen: undefined });
      });
    },
    changeParams: (change) => changeArgs(me, change),
    ran: (output) => ran(me, output),
    hold: (question) =>
      keep(
        hook(
          me.hosts.hooks.hold,
          guardQuestion(name, "hold", question, () => true),
        ),
      ),
    beforeRun: (before) =>
      hook(me.hosts.hooks.beforeRun, (kind, check, signal) => before(kind, check, signal)),
    runFor: (outputs, check, options) => run(me, outputs, { by: "site", ...options }, check),
    follow: () => followTyping(me),
    asks: (by) => asksBy(me, by),
    held: (by, again) => heldNow(me, by, again),
    activateFor: (role, by, again) => activateFor(me, role, by, again),
    canvas: (serve) => {
      if (me.hosts.canvas) throw new TypeError("a feature shows what a run draws: one per model");
      me.hosts.canvas = serve;
      const stop = refuses(me, name, METHOD.canvas, (conn) => conn.canvas !== undefined);
      registered.push(() => {
        stop();
        me.hosts.canvas = undefined;
      });
    },
  };
}
