/**
 * The model's observable state (docs/plan.md D79, D137): the state computed from the package,
 * the engine and the outputs, the snapshot built from it and from the features' slices, and
 * the store that tells the listeners.
 */

import type { OutputSnapshot } from "../../data/snapshot.ts";
import { PlaygroundError } from "../../protocol/index.ts";
import type { Store } from "../store.ts";
import { trackText } from "./document.ts";
import { readOnly } from "./editor-attach.ts";
import { isStaleOut, snapshotOf } from "./outputs.ts";
import type { Parts } from "./parts.ts";
import { hasLanguageServer } from "./session.ts";
import type { ModelSnapshot, Phase, PlaygroundEventMap, PlaygroundState } from "./types.ts";

/** A model's observable state: the store, the last state computed, the features' slices. */
export class SnapshotState {
  store!: Store<CoreSnapshot>;
  everActive = false;
  current: PlaygroundState;
  lastSeen = "";
  /** The keys the built-in features own, and each one's derived part. */
  readonly slices: Record<string, unknown> = {};
  readonly derived = new Set<() => object>();
  readonly ext: Record<string, object> = {};
  readonly extDerive = new Map<string, () => object>();

  constructor() {
    this.current = {
      package: "loading",
      editor: "none",
      engine: "idle",
      server: "off",
      running: [],
      stale: [],
    };
  }
}

/** What the core builds into the snapshot while cells and marks are still its own (D117). */
export type CoreSnapshot = ModelSnapshot;

/**
 * The language server as the engine has it now: what its session says while the engine is ready,
 * and while a restart brings the engine back, `starting`.
 */
function serverNow(me: Parts): PlaygroundState["server"] {
  const l = me.session.conn;
  if (!l) return "off";
  if (!hasLanguageServer(me, l)) return "none";
  if (l.state.kind === "failed") return "failed";
  if (l.state.kind === "ready" || me.session.serverState === "off") return me.session.serverState;
  return "starting";
}

function computeState(me: Parts): PlaygroundState {
  const l = me.session.conn;
  const engine = l?.state;
  const kind = engine?.kind ?? "idle";
  const staleIds = [...me.outputs.outs.keys()].filter((id) => isStaleOut(me, id));
  const owned = [...me.hosts.clients].map((c) => c.state?.(l));
  const error =
    me.session.packageError ?? owned.find((o) => o?.error)?.error ?? me.session.engineError;
  const remote = owned.find((o) => o?.remote)?.remote;
  const variant =
    engine?.kind === "ready" && l
      ? ({
          runtime: l.download.runtime.includes("js") ? "js" : "wasm",
          ...(engine.fallbackInfo ? { fallback: engine.fallbackInfo } : {}),
        } as const)
      : undefined;
  return {
    package: me.session.packageError ? "failed" : l ? "loaded" : "loading",
    editor: me.attach.editor ? "ready" : "none",
    engine: kind,
    server: serverNow(me),
    ...(engine?.kind === "loading"
      ? { progress: { loaded: engine.loaded, total: engine.total } }
      : {}),
    ...(variant ? { variant } : {}),
    running: [...me.outputs.running],
    stale: staleIds,
    ...(error ? { error } : {}),
    ...(remote ? { remote } : {}),
  };
}

/** Recomputes the state; tells the listeners and, if the state changed, the `playground-state` listeners. */
export function refresh(me: Parts): void {
  const next = computeState(me);
  const seen = JSON.stringify(next, (_k, v: unknown) =>
    v instanceof PlaygroundError ? v.toJSON() : v,
  );
  const changed = seen !== me.state.lastSeen;
  me.state.lastSeen = seen;
  me.state.current = next;
  publish(me);
  if (changed) fire(me, "playground-state", next);
}

/** Tells the listeners something besides the state changed. */
export function touched(me: Parts): void {
  trackText(me);
  refresh(me);
}

export function fire(me: Parts, type: keyof PlaygroundEventMap, detail: unknown): void {
  me.model.dispatchEvent(new CustomEvent(type, { detail }));
}

function phase(me: Parts): Phase {
  if (me.disposed) return "ended";
  if (me.outputs.running.size > 0) return "running";
  if (me.state.current.engine !== "idle") {
    me.state.everActive = true;
    return "active";
  }
  if (me.state.everActive) return "ended";
  return me.attach.host || me.attach.editor ? "mounted" : "static";
}

export function buildSnapshot(me: Parts): Omit<CoreSnapshot, "version"> {
  const ids = new Set<string>([...me.model.outputs.map((o) => o.id), ...me.outputs.outs.keys()]);
  const outputs: Record<string, OutputSnapshot> = {};
  const progress: Record<string, { step?: string; since?: number }> = {};
  for (const id of ids) {
    outputs[id] = snapshotOf(me, id);
    if (me.outputs.running.has(id)) progress[id] = me.model.progressOf(id);
  }
  return {
    phase: phase(me),
    code: me.model.code,
    provenance: me.document.provenance,
    setup: me.document.setup,
    prelude: me.document.prelude,
    tests: me.document.tests,
    state: me.state.current,
    outputs,
    progress,
    selection: me.model.selection,
    language: me.model.language,
    readOnly: readOnly(me),
    keymap: me.options.keymap,
    examples: me.session.conn?.manifest.examples.length ?? 0,
    ...sliced(me),
  };
}

/** What the features own: their stored keys, then what each derives now. */
function sliced(me: Parts): Record<string, unknown> {
  const keys: Record<string, unknown> = { ...me.state.slices };
  for (const derive of me.state.derived) Object.assign(keys, derive());
  const ext = Object.entries(me.state.ext);
  if (ext.length > 0)
    keys["ext"] = Object.fromEntries(
      ext.map(([name, stored]) => [name, { ...stored, ...me.state.extDerive.get(name)?.() }]),
    );
  return keys;
}

/** Commits the model's parts as a snapshot, and notifies once per microtask. */
export function publish(me: Parts): void {
  me.state.store.commit(buildSnapshot(me));
  // A change the snapshot does not carry (`label`, `readOnly`) still tells the listeners.
  me.state.store.touch();
}
