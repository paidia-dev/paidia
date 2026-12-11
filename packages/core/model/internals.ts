/**
 * What the framework's own features reach beyond `FeatureHost` (docs/plan.md D117): the
 * model's connection and document, the editor, the way a run starts. A built-in feature is
 * declared with `builtin()` and gets these in `host.core`; a third party's feature does not
 * (`use()` gives it the plain `FeatureHost`). All of it is page code: nothing here is a port, a
 * frame, a launcher or a setting, and a document reaches a worker only through the
 * connection's own admission (D111, D115).
 */

import type {
  Autorun,
  By,
  Connection,
  DocumentSync,
  EngineState,
  Why,
} from "../../kernel/index.ts";
import {
  type PlaygroundError,
  type Position,
  type Role,
  workersFor,
} from "../../protocol/index.ts";
import type { DocumentLayout } from "../code-range.ts";
import type { EditorAdapter } from "../editor.ts";
import type { Prefix } from "../../data/prefix.ts";
import type { Provenance } from "../storage.ts";
import type { Feature, FeatureHost } from "./feature.ts";
import type {
  EditorRung,
  PlaygroundOptions,
  PlaygroundState,
  RemoteState,
  RunOptions,
} from "./types.ts";

/**
 * Whether `role` needs a worker that runs on the site's remote now, or would at the next start
 * (docs/plan.md D93, D125): starting the role then sends the code there. A connection may hold
 * the language server there and run the outputs here, or the reverse.
 */
export function reachesRemote(
  { package: { manifest }, remote }: Pick<Connection, "package" | "remote">,
  role: Role,
): boolean {
  const { workers } = manifest;
  return workersFor(manifest, [role]).some((i) =>
    remote.workers.includes((workers[i] as (typeof workers)[number]).id),
  );
}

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
  /** The editor was made or dropped; also at once when the client registers while an editor exists. */
  editor?(editor: EditorAdapter | undefined, conn: Connection | undefined): void;
  /**
   * Connection options of the playground's own, which replace the ones its options give (the
   * remote: an unknown one is "off"). Users: `remote`; expected second: `lsp` (a server of the
   * page's own).
   */
  options?(): { remote?: string } | undefined;
  /**
   * A connection became the model's, the first or after a move to another engine (D105).
   * Users: `remote` (the elements that name its host); expected second: `lsp` (a session follows
   * the move).
   */
  bind?(conn: Connection): void;
  /**
   * Parts of the state this client owns: `remote`, and an `error` that outranks the engine's.
   * Users: `remote`; expected second: `cells` (`usesError`).
   */
  state?(conn: Connection | undefined): { remote?: RemoteState; error?: PlaygroundError };
  /**
   * Before any worker starts for the playground: an error refuses it. Users: `remote` (consent);
   * expected second: `cells` (a dependency cycle).
   */
  refuse?(conn: Connection): PlaygroundError | undefined;
  /**
   * Whether a run or an output that follows the code waits (`true`): a press of the reader's
   * (`reader`), the site's call (`host`), or an output that follows the code (`auto`). `by` is
   * the event that caused a press. `check` asks about the language server's worker on a
   * remote, not Run's (D125). Users: `remote`, `autorun`.
   */
  held?(
    conn: Connection,
    kind: "reader" | "host" | "auto",
    by: By | "auto",
    check?: boolean,
  ): boolean;
  /** The pointer is over this position of the document, or left the editor. Users: `marks`; expected second: the `lsp` feature's hover card (D85). */
  hover?(position: Position | null): void;
  /** The editor's rung changed (D114). */
  rung?(rung: EditorRung, conn: Connection | undefined): void;
  /** Tells the server the document before a run; true when this client took it. */
  sync?(text: string): boolean;
  /** The playground was reset: the code is the page's again. */
  reset?(): Promise<unknown> | undefined;
  /** The model is about to be disposed: write what you hold. */
  disposing?(): void;
  /**
   * `dependsOn` was set: the cells this one builds on changed. Users: `cells`; expected second:
   * a feature that declares what a cell reads.
   */
  declared?(): void;
  /**
   * A run is about to start, after the engine is ready. Users: `cells` (a dependency's text
   * that the editor holds is put in place first); expected second: W12's stdin and argv up front.
   */
  beforeRun?(): void;
  /**
   * The run inputs of an output (D91) with what the client supplies up front under them: `given`
   * (what the call of `run()` named) wins. Users: `input`.
   */
  inputs?(output: string, given: RunOptions): RunOptions;
  /** Whether this client holds the document open at the worker. */
  open?(): boolean;
  /** `activate()` waits for it after `connect`. */
  settled?(): Promise<unknown> | undefined;
}

/** A place that has code to offer when the playground starts: a share link, a stored program (D105). */
export interface StoredSource {
  /** Lower ranks first: a link comes before the store. */
  readonly rank: number;
  /** `force`: the store alone is asked (`openKey`). */
  lookup(
    names: ReadonlySet<string>,
    force: boolean,
  ): Promise<{ text: string; provenance: Provenance; input?: unknown } | undefined>;
}

export interface Internals {
  readonly options: PlaygroundOptions;
  /** The model's `ready`: the package is loaded. */
  readonly ready: Promise<void>;
  connection(): Connection | undefined;
  /** The loaded package; only after `ready`. */
  package(): Connection["package"];
  /** Why the model asks its connection (D105): who asks, about the document as it is when the kernel looks. */
  why(by: By | "auto"): Why;
  document(): ComposedDocument;
  /** The composed document's most foreign part (D115). */
  trust(): Provenance;
  /** The autorun switch's rules, loaded now; none when the site turned autorun off (D123). Users: `autorun`. */
  autorun(): Promise<Autorun | undefined>;
  /** Who wrote each part of the composed document: the cells it builds on (`foreign` when a part does not say), then its own code. */
  provenances(): readonly Provenance[];
  /** What the editor holds before the code (`Prefix`): the used cells' documents, setup, prelude. */
  prefix(): Prefix | undefined;
  /**
   * Moves the model to the engine its document's provenance calls for. Users: `cells` (a
   * dependency turned foreign); expected second: `remote` (a package that moved to a remote).
   */
  placeEngine(): void;
  /** Runs the live outputs again after the document changed. Users: `cells`; expected second: `lsp` (a server's own changes). */
  scheduleLive(): void;
  /** Tells the worker the document as it is now (headless; the session does it otherwise). */
  syncDocument(): Promise<void>;
  layout(): DocumentLayout;
  editor(): EditorAdapter | undefined;
  uri(): string;
  rung(): EditorRung;
  hasServer(conn: Connection): boolean;
  /**
   * Whether the session asks for the language server now: its worker is wanted (once it is,
   * always, D113), and the site's remote did not refuse it since the last run or `activate()` (D125).
   */
  asksServer(): boolean;
  /** Sets `state.server`; the caller refreshes. */
  serverState(next: "off" | "starting" | "ready" | "failed"): void;
  readonly state: PlaygroundState;
  /** Recomputes the state and publishes the snapshot. */
  refresh(): void;
  /** Publishes after a change the state does not carry. */
  touched(): void;
  /** Records why the engine failed, unless it already has a reason. */
  fail(error: unknown): void;
  /** Tells the worker about the document through `conn`'s admission (a foreign change the reader has not admitted is not sent); whether it was sent. */
  sync(conn: Connection, message: DocumentSync): boolean;
  /** Closes the model's own document at the worker, for a session that takes it over. */
  closeHeadless(): void;
  /** The engine's and the editor's clients: the language server's session, storage. */
  engine(client: EngineClient): () => void;
  /** Where code may come from at the start (share, storage). */
  source(source: StoredSource): () => void;
  /**
   * Looks the sources up again (`force`: the store alone) and takes what they hold; true when
   * there was some. Ignored on a read-only playground (D117).
   */
  loadStored(force: boolean): Promise<boolean>;
  /** Whether the reader edited since the sources were last read (a read in `loadStored` stands by it). */
  edited: boolean;
  /** Makes `text` the code, as the page's own, without the site having written it (what a key falls back to). */
  fallback(text: string): void;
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
