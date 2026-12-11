/**
 * Features (docs/plan.md D117): what a playground has beyond the model core (the language
 * server's session and queries, storage, share links, cells, marks, examples, the remote's
 * state) is a feature. A feature is page code: it does what the site's own script can do and
 * gets nothing more from the framework. It reaches the public model, a slice of the snapshot,
 * parts of the document, the changes of the code, and the language server's queries through
 * `link()`; never a port, a launcher, a setting, a document sync, `initialize`, `start`, or
 * `produce` (a link refuses them).
 *
 * `use(feature)` installs one on a model, once; `loadFeature(name)` imports a built-in one by
 * its name in `modules.ts` (the facade and the elements use it). A site that bundles `createModel`
 * names the features it wants and its bundle holds those and no other.
 *
 * Unstable until 1.0.0: a hook needs two users in the framework's own features, and one with a
 * single user at the release goes.
 */

import type { METHOD, PlaygroundError } from "../../protocol/index.ts";
import type { Provenance } from "../storage.ts";
import type { Model } from "./model.ts";

/** Undoes what a hook registered. */
export type Disposer = () => void;

/**
 * The part of the snapshot a feature owns. A built-in feature's keys sit at the top of the
 * snapshot (they are the keys of today's snapshot); a third party's are under
 * `snapshot.ext[feature.name]`. `set` replaces the keys it names and tells the listeners.
 */
export interface Slice<T extends object> {
  /** Counts the changes of its keys in the snapshot, the derived ones too. */
  readonly version: number;
  /** The keys as they were set, without what `derive` gives. */
  get(): T;
  set(next: Partial<T>): void;
}

/** A change of the code, or of what the document is made of, that a feature may follow. */
export interface CodeChange {
  readonly code: string;
  /** Who made it: the reader typing, the site's call, or a remote source (a link, a collaborator, a store). */
  readonly by: "reader" | "host" | "remote";
  /** `editor`: the editor reported it (typing, a paste, an applied change); `model`: set with no editor. */
  readonly from: "editor" | "model";
}

/**
 * One piece of the document before the reader's own: a cell this one builds on, later a
 * hidden suffix or a file. `provenance` says who wrote it; absent means `foreign`, so a part
 * that does not know is never taken for the site's own (D109, D115).
 */
export interface DocumentPart {
  readonly setup?: string | undefined;
  readonly prelude?: string | undefined;
  readonly code: string;
  readonly provenance?: Provenance | undefined;
  /** `performance.now()` when its text last changed, for the admission a press carries (D115). */
  readonly since?: number | undefined;
}

/** What a feature puts before the reader's document, or why that cannot be done. */
export interface DocumentContribution {
  readonly before: readonly DocumentPart[];
  /** A run refuses with it (a cycle, a dependency in another language). */
  readonly error?: PlaygroundError | undefined;
}

/** A question to the language server about the document, by its name in LSP (docs/protocol.md §4). */
export type QueryMethod = Extract<
  (typeof METHOD)[keyof typeof METHOD],
  { from: "host"; role: "lsp" }
>["name"];

/** The language server's queries from a feature: the methods it named, nothing else. */
export interface Link {
  /** `params` fit the method and name this playground's document; aborting `signal` cancels the query. */
  request<T = unknown>(
    method: QueryMethod,
    params?: unknown,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<T>;
}

/** What a feature may touch. */
export interface FeatureHost {
  /** The public model, nothing more. */
  readonly model: Model;
  /**
   * Snapshot keys this feature owns, with their first values. `derive` gives the part that
   * follows the model without an event: it is called once when a change moved something (the
   * code, the state, an output, an option, what a feature keeps), and not when nothing did. It
   * reads another feature through that feature's API, never through `model.snapshot`: it may run
   * before what the other one `set` is in the snapshot.
   */
  slice<T extends object>(initial: T, derive?: () => Partial<T>): Slice<T>;
  /**
   * Parts of the document before the reader's: each run and each admission sees the composed
   * text, and the most foreign part decides the engine (D109, D115).
   */
  document(contribute: () => DocumentContribution): Disposer;
  /** Called with each change of the code (storage). */
  onCode(listener: (change: CodeChange) => void): Disposer;
  /**
   * The language server's queries from `methods`. A method that carries or runs the document
   * (`initialize`, `textDocument/didOpen`, `playground/produce`) is refused with a `TypeError`.
   */
  link(methods: readonly QueryMethod[]): Link;
  /** Runs once when the model is disposed. */
  onDispose(run: () => void): void;
}

/** A feature: installed once per playground, with the same API after. */
export interface Feature<Api = unknown> {
  /** One per playground; built-in names have no dot, a third party's do (`acme.grader`). */
  readonly name: string;
  /** Installed first, in order. */
  readonly needs?: readonly Feature[];
  install(host: FeatureHost): Api;
}

/**
 * The API of each built-in feature by its name in `modules.ts`, filled in by the feature's
 * own module (interface augmentation): a bundle type-checks `loadFeature("lsp")` only once it
 * imports the module.
 */
// biome-ignore lint/suspicious/noEmptyInterface: augmented by each feature's module
export interface FeatureApis {}
