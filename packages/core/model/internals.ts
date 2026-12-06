/**
 * What the framework's own features reach beyond `FeatureHost` (docs/plan.md D117): the
 * model's connection and document, the editor, the way a run starts. A built-in feature is
 * declared with `builtin()` and gets these in `host.core`; a third party's feature does not
 * (`use()` gives it the plain `FeatureHost`). All of it is page code: nothing here is a port, a
 * frame, a launcher or a setting, and a document reaches a worker only through the
 * connection's own admission (D111, D115).
 */

import type { By, Connection, DocumentSync, EngineState, Why } from "../../kernel/index.ts";
import type { PlaygroundError } from "../../protocol/index.ts";
import type { DocumentLayout } from "../code-range.ts";
import type { EditorAdapter } from "../editor.ts";
import type { Prefix } from "../prefix.ts";
import type { Provenance } from "../storage.ts";
import type { Feature, FeatureHost } from "./feature.ts";
import type { EditorRung, PlaygroundOptions, PlaygroundState } from "./types.ts";

/** The document as the package sees it: the cells it builds on, setup, prelude and code. */
export interface ComposedDocument {
  text: string;
  firstLine: number;
  codeStart: number;
  usesEnd: number;
  usesLines: number;
  hash: string;
}

/** What a feature does when the engine, the editor or a run changes; every member is optional. */
export interface EngineClient {
  /** The engine's state changed (before the model drops a connection that went idle). */
  changed?(conn: Connection, state: EngineState): void;
  /** The engine is ready, a run is about to start, `activate()` runs, or the editor or the rung changed. */
  connect?(conn: Connection): Promise<void>;
  /** The connection is gone: a new activation makes a new one. */
  dropped?(): void;
  /** The editor was made or dropped. */
  editor?(editor: EditorAdapter | undefined, conn: Connection | undefined): void;
  /** The editor's rung changed (D114). */
  rung?(rung: EditorRung, conn: Connection | undefined): void;
  /** Tells the server the document before a run; true when this client took it. */
  sync?(text: string): boolean;
  /** `activate()` waits for it after `connect`. */
  settled?(): Promise<unknown> | undefined;
}

/** Provides what the model's state says beyond the engine's: the remote's (D93). */
export type StateContribution = (conn: Connection | undefined) => Partial<PlaygroundState>;

/** A place that has code to offer when the playground starts: a share link, a stored program (D105). */
export interface StoredSource {
  /** Lower ranks first: a link comes before the store. */
  rank: number;
  /** `force`: the store alone is asked (`openKey`). */
  lookup(
    names: ReadonlySet<string>,
    force: boolean,
  ): Promise<{ text: string; provenance: Provenance } | undefined>;
}

export interface Internals {
  readonly options: PlaygroundOptions;
  /** The model's `ready`: the package is loaded. */
  readonly ready: Promise<void>;
  connection(): Connection | undefined;
  why(by: By | "auto"): Why;
  document(): ComposedDocument;
  layout(): DocumentLayout;
  prefix(): Prefix | undefined;
  editor(): EditorAdapter | undefined;
  uri(): string;
  rung(): EditorRung;
  hasServer(conn: Connection): boolean;
  /** Whether the language server's worker is wanted; once it is, always (D113). */
  wantsServer(): boolean;
  /** Sets the server's state (`state.server`). */
  serverState(next: "off" | "starting" | "ready" | "failed"): void;
  readonly state: PlaygroundState;
  readOnly(): boolean;
  /** Recomputes the state and publishes the snapshot. */
  refresh(): void;
  /** Publishes after a change the state does not carry. */
  touched(): void;
  /** Publishes the snapshot only. */
  publish(): void;
  fire(type: string, detail: unknown): void;
  /** Records why the engine failed, unless it already has a reason. */
  fail(error: unknown): void;
  /** Tells the worker about the document: the session's, or the model's own (`syncDocument`). */
  sync(conn: Connection, message: DocumentSync): void;
  closeHeadless(): void;
  syncDocument(): Promise<void>;
  /** The engine's clients: the language server's session. */
  engine(client: EngineClient): () => void;
  state_(contribute: StateContribution): () => void;
  /** Where code may come from at the start (share, storage). */
  source(source: StoredSource): () => void;
  /**
   * Takes `text` as the code unless the site wrote or the reader edited, or `force`
   * (D105: a link is foreign, a stored program the reader's own); false when it did not.
   */
  adopt(text: string, provenance: Provenance, force: boolean): boolean;
  /** The reader's edit changed this much; the code was edited by the reader since the last `openKey`. */
  edited: boolean;
  /** Writes `text` as the page's own code with provenance `page` (what `openKey` falls back to). */
  fallback(text: string): void;
  /** The presses held back for the reader's agreement to a remote (D93). */
  readonly remoteAsks: number;
  /** Waits for the features the model started loading. */
  settle(promise: Promise<unknown>): void;
  /** A dependency of this cell changed (cells). */
  placeEngine(): void;
  scheduleLive(): void;
  /** Provenance of the composed document (most foreign part decides). */
  trust(): Provenance;
  /** The reader's Run-time wait for a pending prefix change (cells). */
  flushPrefix(): void;
  dependsOnChanged(listener: () => void): () => void;
  installed(name: string): boolean;
}

/** A built-in feature's host: the plain host, and the model's internals. */
export interface BuiltinHost extends FeatureHost {
  readonly core: Internals;
}

export const BUILTIN: unique symbol = Symbol("paidia.builtin");

/** A feature of the framework's own. */
export interface BuiltinFeature<Api = unknown> extends Feature<Api> {
  readonly [BUILTIN]: true;
  install(host: BuiltinHost): Api;
}

/** Declares a built-in feature: its install gets the model's internals too. */
export function builtin<Api>(
  name: string,
  install: (host: BuiltinHost) => Api,
  needs?: readonly Feature[],
): BuiltinFeature<Api> {
  return { name, ...(needs ? { needs } : {}), install, [BUILTIN]: true };
}

export type { PlaygroundError };
