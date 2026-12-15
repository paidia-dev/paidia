/**
 * What the model gives a feature (docs/plan.md D117, D137): `use()` and `feature()`, the
 * `FeatureHost` every feature gets, the core's port for a feature of its own table
 * (`./core-port.ts`), and what a built-in one still reaches beyond them (`Internals`,
 * `./internals.ts`) until it is moved onto the host. Each member of the host registers on the
 * sets and loops the model already has: a hook is an `EngineClient`, a part of the document a
 * contribution, a code listener a listener.
 */

import { documentHash } from "../../data/prefix.ts";
import type { AutorunFacts, By, Connection } from "../../kernel/index.ts";
import { freeze, own } from "../../protocol/freeze.ts";
import type { Method } from "../../protocol/index.ts";
import {
  type CoreFeature,
  type CorePort,
  isCoreFeature,
  type RemoteLink,
  type RemoteNow,
  type ServerClient,
} from "./core-port.ts";
import {
  composedDocument,
  contributed,
  documentLayout,
  editorPrefix,
  fallbackText,
  loadStored,
  makeWhy,
  prefixSoon,
  trust,
} from "./document.ts";
import { editorPartsChanged, editorRung } from "./editor-attach.ts";
import { asError } from "./errors.ts";
import type {
  PlaygroundEventDetailListener,
  PlaygroundEventForwarder,
  PlaygroundEventListener,
  PlaygroundEvents,
} from "./events.ts";
import type { EditorPart, Feature, FeatureApis, FeatureHost } from "./feature.ts";
import type { BuiltinHost, EngineClient, Internals } from "./internals.ts";
import { type FeatureWhen, lackedFeatures, type Placement, type Row } from "../features/table.ts";
import { invalidate, scheduleLive } from "./outputs.ts";
import type { Parts } from "./parts.ts";
import {
  asksServer,
  closeHeadless,
  hasLanguageServer,
  placed,
  placeEngine,
  nameHost,
  remoteNow,
  sessionIs,
  sync,
  syncHeadless,
  uri,
} from "./session.ts";
import { featureSlice, refresh, touched } from "./state.ts";
import type { PlaygroundOptions, RemoteState } from "./types.ts";

/** A model's features: the rows it loads them from, what is installed, what follows the engine. */
export class HostsState {
  /** The rows by name: the core's table and the site's features, from the facade; none for `createModel()`. */
  readonly rows: ReadonlyMap<string, Row>;
  /** The rows whose condition threw or whose load failed: not asked again. */
  readonly failed = new Set<string>();
  readonly features = new Map<string, unknown>();
  readonly loading = new Map<string, Promise<unknown>>();
  readonly disposers: (() => void)[] = [];
  /** What follows the engine and the editor: the language server's session, the features' hooks. */
  readonly clients = new Set<EngineClient>();
  /** The features' parts of the editor (`host.editor.part`). */
  readonly editorParts = new Set<EditorPart>();
  /** The states the features declare (`host.state`), by name. */
  readonly states = new Map<string, () => boolean>();
  /** Who hears every event the model dispatches (`model.onEvent`). */
  readonly listeners = new Set<
    PlaygroundEventListener | PlaygroundEventDetailListener | PlaygroundEventForwarder
  >();
  /** The rows the features serve (`host.engine.on`): one handler per row. */
  readonly served = new Set<Method>();
  /** The feature that asks the reader before code goes to the site's remote: the `remote` part of the state it gives (`CorePort.remote`). */
  remote: ((now: RemoteNow | undefined) => RemoteState | undefined) | undefined;
  /** The feature that holds the language server's session (`CorePort.server`). */
  server: ServerClient | undefined;

  constructor(rows: readonly Row[] = []) {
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

/** An event's name the model dispatches and forwards: the framework's own, or a third party's with a dot. */
export function forwarded(name: string): boolean {
  return name.startsWith("playground-") || name.includes(".");
}

export function use<Api>(me: Parts, feature: Feature<Api> | CoreFeature<Api>): Api {
  if (me.hosts.features.has(feature.name)) return me.hosts.features.get(feature.name) as Api;
  if (me.disposed) throw new Error(`use(${feature.name}): the playground was disposed`);
  const own = isCoreFeature(feature);
  if (!own && !feature.name.includes("."))
    throw new TypeError(
      `A feature of a third party has a dot in its name, like "acme.grader": "${feature.name}"`,
    );
  for (const need of feature.needs ?? []) me.model.use(need);
  const host = hostFor(me, feature, own);
  // A built-in feature's API is frozen: no script of the page patches what another reads (D137).
  const api = own
    ? Object.freeze(
        (feature as CoreFeature<Api>).install(
          { ...host, core: internals(me) } as BuiltinHost,
          port(me),
        ),
      )
    : (feature as Feature<Api>).install(host);
  me.hosts.features.set(feature.name, api);
  return api;
}

/**
 * The API of the feature `name`: at once if it is installed; a built-in one is loaded by its
 * row of the core's table. A site's feature (a name with a dot) is the one `use()` installed:
 * once what is loading is in, a name nobody installed rejects with a `TypeError`.
 */
export function feature<N extends keyof FeatureApis>(me: Parts, name: N): Promise<FeatureApis[N]> {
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
    loading = row.load().then((loaded) => me.model.use(loaded));
    me.hosts.loading.set(name, loading);
    const done = () => me.hosts.loading.delete(name);
    loading.then(done, done);
  }
  return loading as Promise<FeatureApis[N]>;
}

/**
 * Loads each feature whose row's condition holds now (`features/table.ts`): asked when the model
 * is made, after `update()` and `edit()`, when the connection is made and when the engine is
 * ready. A row whose condition threw or whose load failed is not asked again; `feature(name)`
 * still tries it. Resolves when those are in.
 */
export async function loadWanted(me: Parts): Promise<void> {
  if (me.disposed || me.hosts.rows.size === 0) return;
  const options = featureOptions(me);
  const conn = me.session.conn;
  const variant = conn?.package.download.variant ?? 0;
  const placement: Placement | undefined = conn && {
    remote: conn.remote.facts !== undefined,
    variant,
    lacks: lackedFeatures(conn.package.manifest, variant),
  };
  const asked = (when: FeatureWhen): boolean =>
    when.option?.(options) === true ||
    (conn !== undefined && when.manifest?.(conn.package.manifest, options) === true) ||
    (placement !== undefined && when.placement?.(placement, options) === true);
  const loads: Promise<unknown>[] = [];
  const { features, loading, failed } = me.hosts;
  for (const row of me.hosts.rows.values()) {
    if (features.has(row.name) || loading.has(row.name) || failed.has(row.name)) continue;
    let wanted = false;
    try {
      wanted = asked(row.when);
    } catch (error) {
      failed.add(row.name);
      console.error(`the feature ${row.name}: when() threw:`, error);
    }
    if (wanted)
      loads.push(feature(me, row.name as keyof FeatureApis).catch(() => failed.add(row.name)));
  }
  await Promise.all(loads);
}

/** The features this model started loading are in: a run and an editor wait for them. */
export async function installed(me: Parts): Promise<void> {
  while (me.hosts.loading.size > 0)
    await Promise.all([...me.hosts.loading.values()]).catch(() => undefined);
}

/**
 * The playground's options as a feature reads them: a frozen copy of its own keys, made at each
 * call, so no write (`update()`, `setKeymap()`, `openKey()`) leaves one behind.
 */
export function featureOptions(me: Parts): Readonly<PlaygroundOptions> {
  return Object.freeze(own(me.options));
}

/** The states the features hold now, by their `holds()`. */
export function featureStates(me: Parts): string[] {
  const held: string[] = [];
  for (const [name, holds] of me.hosts.states) if (holds()) held.push(name);
  return held;
}

/** Hands an event the model dispatched to `onEvent`'s listeners; false when one cancelled it. */
export function heard(me: Parts, event: Event): boolean {
  if (me.hosts.listeners.size === 0 || !(event instanceof CustomEvent) || !forwarded(event.type))
    return true;
  let kept = true;
  const init = { cancelable: event.cancelable };
  for (const listener of [...me.hosts.listeners]) {
    try {
      const given = (listener as (name: string, detail: unknown, init: object) => unknown)(
        event.type,
        event.detail,
        init,
      );
      if (given === false) kept = false;
    } catch (error) {
      // As a DOM listener's: reported, and the others still hear the event.
      globalThis.reportError?.(error);
    }
  }
  return kept;
}

/** A feature's part of the document changed: what follows the document follows it. */
function documentMoved(me: Parts): void {
  placeEngine(me);
  scheduleLive(me);
  void syncHeadless(me).catch(() => {});
  prefixSoon(me);
  touched(me, true);
}

/** The frozen copies of each loaded package's manifest that features are given, one per package. */
const manifests = new WeakMap<Connection["package"], Connection["package"]["manifest"]>();

/**
 * A deep-frozen copy of a package's manifest, made once: the kernel reads its own object at each
 * start (placement, files, workers), so a feature never holds it.
 */
function manifestCopy(facts: Connection["package"]): Connection["package"]["manifest"] {
  let copy = manifests.get(facts);
  if (!copy) {
    copy = freeze(structuredClone(facts.manifest));
    manifests.set(facts, copy);
  }
  return copy;
}

/** Adds an engine client for one hook; the disposer takes it out. */
function hook(me: Parts, client: EngineClient): () => void {
  me.hosts.clients.add(client);
  return () => void me.hosts.clients.delete(client);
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

function hostFor(me: Parts, feature: Feature | CoreFeature, own: boolean): FeatureHost {
  const off =
    <T>(set: Set<T>, value: T) =>
    () =>
      void set.delete(value);
  return {
    model: me.model,
    options: () => featureOptions(me),
    package: () => {
      const conn = me.session.conn;
      if (!conn) return undefined;
      const facts = conn.package;
      return Object.freeze({
        manifest: manifestCopy(facts),
        base: new URL(facts.base),
        variant: facts.download.variant,
        negotiated: freeze(conn.negotiated),
      });
    },
    slice: (initial, derive) => featureSlice(me, { name: feature.name, own }, initial, derive),
    document: {
      contribute: (get) => {
        // A part placed after the engine may be foreign: the engine is placed again (D105).
        me.document.contributions.add(get);
        documentMoved(me);
        return {
          invalidate: () => documentMoved(me),
          remove: () => {
            if (me.document.contributions.delete(get)) documentMoved(me);
          },
        };
      },
      onCode: (listener) => {
        me.document.codeListeners.add(listener);
        return off(me.document.codeListeners, listener);
      },
      composed: () => composedDocument(me),
    },
    run: {
      beforeRun: (before) => hook(me, { beforeRun: (by) => before(by) }),
      inputs: (give) =>
        hook(me, { inputs: (output, given, trigger) => give(output, given, trigger) }),
    },
    outputs: {
      produce: (id, options = {}) => {
        const range = ownKey(options, "range");
        void me.model.run(id, range === undefined ? {} : { range }).then(undefined, () => {});
      },
      invalidate: (ids) => invalidate(me, ids),
    },
    hold: (question) =>
      hook(me, { held: (_conn, kind, by, check = false) => question({ kind, by, check }) }),
    editor: {
      part: (part) => {
        me.hosts.editorParts.add(part);
        editorPartsChanged(me);
        return () => {
          if (me.hosts.editorParts.delete(part)) editorPartsChanged(me);
        };
      },
    },
    engine: {
      call: async (row, params, options = {}) => {
        if ((row as Method).admits === "run")
          throw new TypeError(
            `${row.name} runs the document: outputs.produce() asks for an output`,
          );
        // Own keys by name: what else the object carries (a `why`, a `during`) or inherits is not passed on.
        const by = ownKey(options, "by");
        const signal = ownKey(options, "signal");
        const timeoutMs = ownKey(options, "timeoutMs");
        await me.session.ready;
        const conn = await placed(me);
        if (me.disposed || !conn) throw new Error(`${row.name}: the playground was disposed`);
        return conn.call(row, named(row, params, conn) as never, {
          why: makeWhy(me, by ?? "host"),
          ...(signal === undefined ? {} : { signal }),
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
        });
      },
      tell: (row, params) => {
        const conn = me.session.conn;
        if (conn) conn.tell(row, named(row, params, conn) as never);
      },
      on: (row, handler) => {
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
            globalThis.reportError?.(error);
          }
        };
        const unhook = hook(me, { bind: serve });
        if (me.session.conn) serve(me.session.conn);
        return () => {
          unhook();
          stop?.();
          stop = undefined;
          me.hosts.served.delete(row);
        };
      },
      onReady: (ready) =>
        hook(me, {
          connect: async () => {
            await ready();
          },
        }),
    },
    emit: (name, detail, init = {}) => emit(me, own, name, detail, init.cancelable === true),
    state: (name, holds) => {
      if (me.disposed) throw new Error(`state(${name}): the playground was disposed`);
      if (!stateName(feature.name, own, name))
        throw new TypeError(
          own
            ? `a state is a lower-case CSS identifier: "${name}"`
            : `a site's state is its vendor, two hyphens and a lower-case name, like "acme--graded": "${name}"`,
        );
      if (me.hosts.states.has(name)) throw new TypeError(`the state "${name}" is held already`);
      me.hosts.states.set(name, holds);
      refresh(me, true);
      return () => {
        if (me.hosts.states.get(name) !== holds) return;
        me.hosts.states.delete(name);
        refresh(me, true);
      };
    },
    onReset: (reset) =>
      hook(me, {
        reset: async () => {
          await reset();
        },
      }),
    onDispose: (run) => void me.hosts.disposers.push(run),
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
  return me.model.dispatchEvent(new CustomEvent(name, { detail, cancelable }));
}

/** The core's port (`./core-port.ts`): only a feature of the core's own table gets it. */
function port(me: Parts): CorePort {
  return {
    source: (source) => {
      me.document.sources.add(source);
      return () => void me.document.sources.delete(source);
    },
    loadStored: (force) => loadStored(me, force),
    fallback: (text) => fallbackText(me, text),
    remote: (state) => {
      if (me.hosts.remote)
        throw new TypeError("a feature asks for the remote already: one per model");
      me.hosts.remote = state;
      refresh(me, true);
      return Object.freeze<RemoteLink>({
        now: () => remoteNow(me),
        allow: (by) => {
          const allowed = me.session.conn?.remote.allow(by) === true;
          if (allowed) refresh(me, true);
          return allowed;
        },
        names: (element, question) => nameHost(me, element, question),
        changed: () => refresh(me, true),
      });
    },
    autorun: async (originalHash) => {
      await me.session.ready;
      const gate = await me.session.conn?.autorun();
      if (!gate) return undefined;
      const facts = (): AutorunFacts => ({
        hash: documentHash(me.model.code),
        originalHash,
        provenances: [
          ...contributed(me).before.map((part) => part.provenance ?? "foreign"),
          me.document.provenance,
        ],
        remote: (me.session.conn?.remote.workers.length ?? 0) > 0,
      });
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
      return Object.freeze({
        wanted: () => {
          const l = me.session.conn;
          return l !== undefined && hasLanguageServer(me, l) && asksServer(me);
        },
        state: (next: "off" | "starting" | "ready" | "failed", error?: unknown) => {
          sessionIs(me, next);
          if (next === "failed" && error !== undefined) me.session.engineError ??= asError(error);
          refresh(me, true);
        },
        closeHeadless: () => closeHeadless(me),
        foreign: () => me.session.conn?.foreign === true,
      });
    },
  };
}

/** What a built-in feature reaches beyond `FeatureHost` (`internals.ts`). */
function internals(me: Parts): Internals {
  return {
    options: me.options,
    ready: me.session.ready,
    connection: () => me.session.conn,
    package: () => (me.session.conn as Connection).package,
    why: (by: By | "auto") => makeWhy(me, by),
    document: () => composedDocument(me),
    trust: () => trust(me),
    autorun: async () => {
      await me.session.ready;
      return me.session.conn?.autorun();
    },
    provenances: () => [
      ...contributed(me).before.map((part) => part.provenance ?? "foreign"),
      me.document.provenance,
    ],
    prefix: () => editorPrefix(me),
    placeEngine: () => placeEngine(me),
    scheduleLive: () => scheduleLive(me),
    syncDocument: () => syncHeadless(me),
    layout: () => documentLayout(me),
    editor: () => me.attach.editor,
    uri: () => uri(me),
    rung: () => editorRung(me),
    hasServer: (conn) => hasLanguageServer(me, conn),
    asksServer: () => asksServer(me),
    serverState: (next) => sessionIs(me, next),
    get state() {
      return me.state.current;
    },
    refresh: () => refresh(me, true),
    touched: () => touched(me, true),
    fail: (error) => {
      me.session.engineError ??= asError(error);
    },
    sync: (conn, message) => sync(me, conn, message),
    closeHeadless: () => closeHeadless(me),
    source: (source) => {
      me.document.sources.add(source);
      return () => void me.document.sources.delete(source);
    },
    loadStored: (force) => loadStored(me, force),
    get edited() {
      return me.document.edited;
    },
    set edited(value: boolean) {
      me.document.edited = value;
    },
    fallback: (text) => fallbackText(me, text),
    engine: (client) => {
      me.hosts.clients.add(client);
      // A feature loaded after the editor was made (`lsp` loads when the engine connects) follows it from now.
      if (me.attach.editor) client.editor?.(me.attach.editor, me.session.conn);
      return () => void me.hosts.clients.delete(client);
    },
  };
}
