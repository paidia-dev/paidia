/**
 * What the model gives a feature (docs/plan.md D117, D137): `use()` and `loadFeature()`, the
 * `FeatureHost` of a site's feature, and what a built-in one reaches beyond it (`Internals`,
 * `./internals.ts`).
 */

import {
  type Connection,
  QUERIES,
  QUERY_NOTIFICATIONS,
  type QueryMethod,
  type QueryNotification,
} from "../../kernel/index.ts";
import { diffText } from "../changes.ts";
import {
  composedDocument,
  contributed,
  documentLayout,
  editorPrefix,
  ignored,
  loadStored,
  makeWhy,
  provenanceIs,
  trust,
} from "./document.ts";
import { editorRung, readOnly } from "./editor-attach.ts";
import { asError } from "./errors.ts";
import type { Feature, FeatureApis, FeatureHost, Link, Slice } from "./feature.ts";
import {
  BUILTIN,
  type BuiltinFeature,
  type BuiltinHost,
  type EngineClient,
  type Internals,
} from "./internals.ts";
import type { FeatureLoaders } from "./model.ts";
import { scheduleLive } from "./outputs.ts";
import type { Parts } from "./parts.ts";
import {
  closeHeadless,
  hasLanguageServer,
  placed,
  placeEngine,
  sync,
  syncHeadless,
  uri,
  wantsServer,
} from "./session.ts";
import { publish, refresh, touched } from "./state.ts";

/** A model's features: the loaders, what is installed, what follows the engine. */
export class HostsState {
  // Features (D117).
  readonly loaders: FeatureLoaders | undefined;
  readonly features = new Map<string, unknown>();
  readonly loading = new Map<string, Promise<unknown>>();
  readonly disposers: (() => void)[] = [];
  /** What follows the engine and the editor: the language server's session. */
  readonly clients = new Set<EngineClient>();

  constructor(loaders: FeatureLoaders | undefined) {
    this.loaders = loaders;
  }
}

export function use<Api>(me: Parts, feature: Feature<Api>): Api {
  if (me.hosts.features.has(feature.name)) return me.hosts.features.get(feature.name) as Api;
  if (me.disposed) throw new Error(`use(${feature.name}): the playground was disposed`);
  const own = (feature as Partial<BuiltinFeature>)[BUILTIN] === true;
  if (!own && !feature.name.includes("."))
    throw new TypeError(
      `A feature of a third party has a dot in its name, like "acme.grader": "${feature.name}"`,
    );
  for (const need of feature.needs ?? []) me.model.use(need);
  const api = feature.install(hostFor(me, feature, own));
  me.hosts.features.set(feature.name, api);
  return api;
}

export function loadFeature<N extends keyof FeatureApis>(
  me: Parts,
  name: N,
): Promise<FeatureApis[N]> {
  if (me.hosts.features.has(name))
    return Promise.resolve(me.hosts.features.get(name) as FeatureApis[N]);
  let loading = me.hosts.loading.get(name);
  if (!loading) {
    const load = me.hosts.loaders?.[name];
    if (!load)
      return Promise.reject(
        new TypeError(
          `no loader for the feature "${name}": a model made by createModel() takes the feature you import, use(feature)`,
        ),
      );
    loading = load(me.model, me.options).then((feature) => me.model.use(feature));
    me.hosts.loading.set(name, loading);
    const done = () => me.hosts.loading.delete(name);
    loading.then(done, done);
  }
  return loading as Promise<FeatureApis[N]>;
}

/** The features this model started loading are in: a run and an editor wait for them. */
export async function installed(me: Parts): Promise<void> {
  while (me.hosts.loading.size > 0)
    await Promise.all([...me.hosts.loading.values()]).catch(() => undefined);
}

function hostFor(me: Parts, feature: Feature, own: boolean): FeatureHost | BuiltinHost {
  const off =
    <T>(set: Set<T>, value: T) =>
    () =>
      void set.delete(value);
  const host: FeatureHost = {
    model: me.model,
    slice: <T extends object>(initial: T, derive?: () => Partial<T>): Slice<T> => {
      if (own) {
        Object.assign(me.state.slices, initial);
        if (derive) me.state.derived.add(derive);
        const keys = Object.keys(initial) as (keyof T)[];
        publish(me);
        return {
          get: () => Object.fromEntries(keys.map((k) => [k, me.state.slices[k as string]])) as T,
          set: (next) => {
            Object.assign(me.state.slices, next);
            publish(me);
          },
        };
      }
      me.state.ext[feature.name] = { ...initial };
      if (derive) me.state.extDerive.set(feature.name, derive);
      publish(me);
      return {
        get: () => me.state.ext[feature.name] as T,
        set: (next) => {
          me.state.ext[feature.name] = { ...me.state.ext[feature.name], ...next };
          publish(me);
        },
      };
    },
    document: (contribute) => {
      me.document.contributions.add(contribute);
      return off(me.document.contributions, contribute);
    },
    onCode: (listener) => {
      me.document.codeListeners.add(listener);
      return off(me.document.codeListeners, listener);
    },
    link: (methods, notifications = []) => link(me, methods, notifications),
    onDispose: (run) => void me.hosts.disposers.push(run),
  };
  return own ? { ...host, core: internals(me) } : host;
}

/** What a built-in feature reaches beyond `FeatureHost` (`internals.ts`). */
function internals(me: Parts): Internals {
  return {
    options: me.options,
    ready: me.session.ready,
    connection: () => me.session.conn,
    package: () => (me.session.conn as Connection).package,
    why: (by) => makeWhy(me, by),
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
    wantsServer: () => wantsServer(me),
    serverState: (next) => {
      me.session.serverState = next;
    },
    get state() {
      return me.state.current;
    },
    refresh: () => refresh(me),
    touched: () => touched(me),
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
    fallback: (text) => {
      if (readOnly(me)) return ignored(me);
      provenanceIs(me, "page");
      if (me.attach.editor) me.attach.editor.applyRemote(diffText(me.attach.editor.text(), text));
      else me.document.code = text;
      touched(me);
    },
    engine: (client) => {
      me.hosts.clients.add(client);
      // A feature loaded after the editor was made (`lsp` loads when the engine connects) follows it from now.
      if (me.attach.editor) client.editor?.(me.attach.editor, me.session.conn);
      return () => void me.hosts.clients.delete(client);
    },
  };
}

/** The language server's queries from the methods a feature named, over the connection's closed list (D111). */
function link(
  me: Parts,
  methods: readonly QueryMethod[],
  notifications: readonly QueryNotification[],
): Link {
  for (const m of methods)
    if (!(QUERIES as readonly string[]).includes(m))
      throw new TypeError(`${m} is not a query: a feature's link sends only ${QUERIES.join(", ")}`);
  for (const n of notifications)
    if (!(QUERY_NOTIFICATIONS as readonly string[]).includes(n))
      throw new TypeError(
        `${n} is not a query notification: a feature's link sends only ${QUERY_NOTIFICATIONS.join(", ")}`,
      );
  return {
    request: async <T>(method: QueryMethod, params?: unknown, options?: { timeoutMs?: number }) => {
      if (!methods.includes(method))
        throw new TypeError(`this feature's link did not name ${method}`);
      await me.session.ready;
      return (await placed(me)).request<T>(method, params, options).result;
    },
    notify: (method, params) => {
      if (!notifications.includes(method))
        throw new TypeError(`this feature's link did not name ${method}`);
      me.session.conn?.notify(method, params);
    },
  };
}
