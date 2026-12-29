/**
 * The model's observable state (docs/plan.md D79, D137): the state computed from the package,
 * the engine and the outputs, the snapshot's slices, and the store that tells the listeners.
 *
 * A slice is the keys of the snapshot one concern owns, with a version that counts their changes.
 * A change reads the core's slices again and compares each with what the snapshot holds; an
 * output's snapshot is built only after that output moved; a feature's slice is read after it was
 * set, and one that derives a part, after anything moved. A slice is what the listeners are told,
 * never what admission or a start is decided on: those read the model's own state.
 */

import type { OutputSnapshot } from "../../data/snapshot.ts";
import { logOnce } from "../../data/log-once.ts";
import type { PlaygroundError, PlaygroundErrorCode, Role } from "../../protocol/index.ts";
import { createStore, type Store, share } from "../store.ts";
import { turnedOff } from "./aids.ts";
import { trackText } from "./document.ts";
import { editorRung, readOnly } from "./editor-attach.ts";
import type { Disposer, Slice } from "./feature.ts";
import { dispatch, featureStates, workState } from "./hosts.ts";
import { snapshotOf, staleOuts } from "./outputs.ts";
import type { Parts } from "./parts.ts";
import { hasLanguageServer, remoteNow, remoteUnknown } from "./session.ts";
import { fixedParts } from "./tokens.ts";
import type { ModelSnapshot, PlaygroundEventMap, PlaygroundState, RunProgress } from "./types.ts";

/** A model's observable state: the store, the last state computed, the slices. */
export class SnapshotState {
  store!: Store<ModelSnapshot>;
  current: PlaygroundState;
  /** The state the `playground-state` listeners were last told; none before the first `refresh()`. */
  told: PlaygroundState | undefined;
  /** The core's slices, each read again at each change. */
  core!: CoreSlices;
  /** The features' slices, in the order they were installed. */
  readonly features: FeatureSlice[] = [];

  constructor() {
    this.current = {
      package: "loading",
      editorReady: false,
      engine: "idle",
      server: "off",
      running: [],
      stale: [],
    };
  }
}

/** The keys of the snapshot one concern owns. */
interface SnapshotSlice {
  /** Counts the changes of the keys. */
  version: number;
  /** The keys as they are now. */
  readonly read: () => Partial<ModelSnapshot>;
}

interface FeatureSlice extends SnapshotSlice {
  /** The feature computes a part of it, which may follow anything in the model. */
  readonly derives: boolean;
  /** It was set since it was last read. */
  set: boolean;
}

type CoreSlices = Readonly<Record<"document" | "state" | "outputs" | "editor", SnapshotSlice>>;

/**
 * The language server as the engine has it now: what its session says while the engine is ready,
 * and while a restart brings the engine back, `starting`.
 */
function serverNow(me: Parts): PlaygroundState["server"] {
  const l = me.session.conn;
  if (!l || me.disposed) return "off";
  if (!hasLanguageServer(me, l)) return "none";
  if (l.state.kind === "failed") return "failed";
  if (l.state.kind === "ready" || me.session.serverState === "off") return me.session.serverState;
  return "starting";
}

function computeState(me: Parts): PlaygroundState {
  const l = me.session.conn;
  // A disposed model has no engine, whatever the shared one does for other playgrounds.
  const engine = me.disposed ? undefined : l?.state;
  const kind = engine?.kind ?? "idle";
  const error = sameError(
    me.state.current.error,
    me.session.packageError ?? remoteUnknown(me) ?? me.session.engineError,
  );
  const remote = me.hosts.remote?.(remoteNow(me));
  const server = serverNow(me);
  // On an engine that runs already: the files of a server that joins it (D178), or a lazy one that
  // this playground's run or its server waits for (D189).
  const { arriving } = l ?? {};
  const waits = (role: Role) => arriving?.waiting?.includes(role) === true;
  const its =
    server === "starting" ||
    (server === "ready" && waits("lsp")) ||
    (me.outputs.going.size > 0 && waits("outputs"));
  const files = engine?.kind === "loading" ? engine : engine?.kind === "ready" && its && arriving;
  const download = files ? { loaded: files.loaded, total: files.total } : undefined;
  const runs =
    engine?.kind === "ready" && l
      ? ({
          runtime: l.package.download.runtime.includes("js") ? "js" : "wasm",
          ...(engine.fallbackInfo ? { fallback: engine.fallbackInfo } : {}),
        } as const)
      : {};
  // Whose act the shared engine starts for (D12): the others' buttons stay as they are.
  const { going, waits: waiting } = me.outputs;
  const asked = me.session.activated || going.size > 0 || waiting.size > 0;
  return {
    package: me.session.packageError ? "failed" : l ? "loaded" : "loading",
    editorReady: me.attach.editor !== undefined,
    engine: kind,
    ...(asked && (kind === "loading" || kind === "starting") ? { awaitsEngine: true } : {}),
    server,
    ...(download ? { download } : {}),
    ...runs,
    ...(me.outputs.waits.size > 0 ? { waiting: true } : {}),
    running: [...me.outputs.going.keys()],
    stale: staleOuts(me),
    ...(me.outputs.due.size > 0 ? { due: [...me.outputs.due] } : {}),
    ...(engine && l?.stuck ? { stuck: true } : {}),
    ...workState(me),
    ...(error ? { error } : {}),
    // Without its package there is no editor either, which `error` says.
    ...(me.attach.editorMissed && !me.session.packageError
      ? { editorError: me.attach.editorMissed }
      : {}),
    ...(remote ? { remote } : {}),
  };
}

/** `next`, or `last` when it says the same: an error made again is no news. */
function sameError(
  last: PlaygroundError | undefined,
  next: PlaygroundError | undefined,
): PlaygroundError | undefined {
  if (!last || !next || last === next) return next;
  const said = last.toJSON();
  return share(said, next.toJSON()) === said ? last : next;
}

/**
 * Recomputes the state; tells the listeners and, if the state changed, the `playground-state`
 * listeners. `follow`: see `publish()`.
 */
export function refresh(me: Parts, follow = false): void {
  me.state.current = computeState(me);
  publish(me, follow);
  const { state } = me.state.store.get();
  me.state.current = state;
  if (state === me.state.told) return;
  me.state.told = state;
  logFailure(me, state);
  fire(me, "playground-state", state);
}

/** Codes that a playground says in full to the reader, or that are the reader's own doing or the next question. */
const READERS: readonly PlaygroundErrorCode[] = [
  "no-variant",
  "no-webassembly",
  "remote-consent",
  "cancelled",
];

/** Why the package, the engine or the server failed is the developer's to read: the page says it in a sentence (D226). */
function logFailure(me: Parts, state: PlaygroundState): void {
  const failed =
    state.package === "failed" || state.engine === "failed" || state.server === "failed";
  if (failed && state.error && !READERS.includes(state.error.code)) {
    // A package that is asked for again fails with the same words each time (D247).
    const known = state.package === "failed" && me.again.said.has(state.error.message);
    if (!known) logOnce(state.error);
    if (state.package === "failed") me.again.said.add(state.error.message);
  }
  // The reader's variant runs, slower or with less: why the one before it did not is told nowhere else.
  if (state.fallback?.kind === "refused") logOnce(state.fallback.error);
}

/** Tells the listeners something besides the state changed. `follow`: see `publish()`. */
export function touched(me: Parts, follow = false): void {
  trackText(me);
  refresh(me, follow);
}

export function fire(me: Parts, type: keyof PlaygroundEventMap, detail: unknown): void {
  dispatch(me, new CustomEvent(type, { detail }));
}

/** The states for `:state()`: the model's own by its state, then the features' (`host.state`), sorted. */
function statesOf(me: Parts, state: PlaygroundState): readonly string[] {
  const states = featureStates(me);
  if (state.package === "loading") states.push("loading");
  if (state.package === "failed" || state.engine === "failed") states.push("failed");
  if (state.engine === "idle" && state.package === "loaded") states.push("idle");
  if (state.engine === "loading" || state.engine === "starting") states.push("activating");
  if (state.engine === "ready") states.push("ready");
  if (state.engine === "restarting") states.push("restarting");
  if (state.running.length > 0) states.push("running");
  if (state.stale.length > 0) states.push("stale");
  if (state.server === "starting") states.push("server-starting");
  if (state.server === "ready") states.push("server-ready");
  if (state.fallback) states.push("fallback");
  // A built-in feature may hold a name the model gives itself too: listed once.
  return [...new Set(states)].sort();
}

/** The core's slices: what each reads, from the part of the model that owns it. */
function coreSlices(me: Parts): CoreSlices {
  const slice = (read: SnapshotSlice["read"]): SnapshotSlice => ({ version: 0, read });
  return {
    document: slice(() => ({
      code: me.model.code,
      original: me.document.original,
      provenance: me.document.provenance,
      canUndoReset: me.document.beforeReset !== undefined,
      share: me.options.share === true,
      setup: me.options.setup,
      prelude: me.options.prelude,
      tests: me.options.tests,
      selection: me.model.selection,
    })),
    // As `refresh()` computed it last.
    state: slice(() => ({
      state: me.state.current,
      states: statesOf(me, me.state.current),
      examples: me.model.language?.examples.length ?? 0,
    })),
    outputs: slice(() => outputKeys(me)),
    editor: slice(() => ({
      history: historyNow(me),
      readOnly: readOnly(me),
      editorRung: editorRung(me),
      keymap: me.options.keymap,
      wrap: me.options.wrap === true,
      disable: turnedOff(me),
      fixed: fixedParts(me),
      language: me.model.language,
    })),
  };
}

/** Whether the editor's history has a step back and one forth. */
function historyNow(me: Parts): ModelSnapshot["history"] {
  const history = me.attach.editor?.history;
  return history && { undo: history.undoable, redo: history.redoable };
}

/** The outputs: one's snapshot is built again only if that output moved since (`outputMoved`). */
function outputKeys(me: Parts): Pick<ModelSnapshot, "outputs" | "progress"> {
  // There is no store yet while the first snapshot is made.
  const last = me.state.store?.get().outputs;
  const ids = new Set<string>([...me.model.outputs.map((o) => o.id), ...me.outputs.outs.keys()]);
  const outputs: Record<string, OutputSnapshot> = {};
  const progress: Record<string, RunProgress> = {};
  for (const id of ids) {
    outputs[id] = (me.outputs.moved.has(id) ? undefined : last?.[id]) ?? snapshotOf(me, id);
    if (me.outputs.going.has(id)) progress[id] = me.model.progressOf(id);
  }
  me.outputs.moved.clear();
  return { outputs, progress };
}

/** Makes the model's snapshot, once its parts are there; `empty`: the keys of features not installed yet. */
export function startSnapshot(me: Parts, empty: object = {}): void {
  me.state.core = coreSlices(me);
  me.state.store = createStore<ModelSnapshot>(
    Object.assign({}, empty, ...Object.values(me.state.core).map((slice) => slice.read())),
  );
}

/**
 * A feature's slice (`FeatureHost.slice`): a built-in feature's keys sit at the top of the
 * snapshot, a third party's under `ext[feature]`. `registered` gets what takes the slice and its keys back.
 */
export function featureSlice<T extends object>(
  me: Parts,
  feature: { readonly name: string; readonly own: boolean },
  initial: T,
  derive?: () => Partial<T>,
  registered?: Disposer[],
): Slice<T> {
  const before = me.state.store.get() as unknown as Record<string, unknown>;
  registered?.push(() => {
    me.state.features.splice(me.state.features.indexOf(slice), 1);
    const ext: Record<string, unknown> = { ...me.state.store.get().ext };
    delete ext[feature.name];
    const keys = feature.own
      ? Object.fromEntries(Object.keys(initial).map((key) => [key, before[key]]))
      : { ext: before["ext"] === undefined && Object.keys(ext).length === 0 ? undefined : ext };
    me.state.store.commit(keys as Partial<ModelSnapshot>);
  });
  let stored: T = { ...initial };
  const slice: FeatureSlice = {
    version: 0,
    derives: derive !== undefined,
    set: true,
    read() {
      const keys = { ...stored, ...derive?.() };
      return feature.own ? keys : { ext: { ...me.state.store.get().ext, [feature.name]: keys } };
    },
  };
  me.state.features.push(slice);
  publish(me, true);
  return {
    get: () => stored,
    get version() {
      return slice.version;
    },
    set(next) {
      stored = { ...stored, ...next };
      slice.set = true;
      publish(me, true);
    },
  };
}

/**
 * Reads the slices that may have moved again, makes what changed current, and notifies once per
 * microtask. `follow`: something moved that no slice of the core shows (what a feature keeps, the
 * tokens, the editor's label), so what features derive is read again too.
 */
export function publish(me: Parts, follow = false): void {
  const { store, core, features } = me.state;
  let moved = follow;
  const read = (slice: SnapshotSlice): void => {
    if (!store.commit(slice.read())) return;
    slice.version++;
    moved = true;
  };
  Object.values(core).forEach(read);
  // Each derived part once, whichever of the features' slices before it moved.
  for (const slice of moved ? features.filter((f) => f.set || f.derives) : []) {
    slice.set = false;
    read(slice);
  }
  // A change the snapshot does not carry (`label`, `readOnly`) still tells the listeners.
  store.touch();
}
