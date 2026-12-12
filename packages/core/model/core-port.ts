/**
 * What the kernel reserves, for the features of the core's own table (docs/plan.md D137). A
 * feature reaches the model through `FeatureHost` (`./feature.ts`), the same for the framework's
 * features and a site's. A few acts are not on it: a start, a document sync, `initialize`,
 * admission, the remote's consent, `autorun()`, and setting who wrote the code, on which the
 * kernel's admission decides (D105, D115). A built-in feature that needs one gets this port as
 * the second argument of its `install`; only a feature the core declared with `coreFeature()`
 * receives it, and no package entry exports its type.
 *
 * Each member is a named function of the model's own modules; none hands out the connection. A
 * new member is a change of its own, read a second time for security.
 */

import type { Manifest } from "../../protocol/index.ts";
import type { Provenance } from "../storage.ts";
import type { Feature, FeatureHost } from "./feature.ts";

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

/** The reserved acts a feature of the core's own table may ask for. */
export interface CorePort {
  /**
   * Offers code for the start of the playground, with who wrote it (`share`, `storage`): the
   * code a source gives takes its provenance (D105, D115).
   */
  source(source: StoredSource): () => void;
  /**
   * Looks the sources up again and takes what they hold, unless the site wrote the code or the
   * reader edited it (`force`: the store alone is asked, and what it holds replaces the code
   * whatever happened). True when there was some. A read-only playground takes none (D117).
   */
  loadStored(force: boolean): Promise<boolean>;
  /**
   * Makes `text` the code, as the page's own, without the site having written it: what a storage
   * key starts with when nothing is kept under it. A read-only playground ignores it.
   */
  fallback(text: string): void;
  /**
   * The package's manifest and its directory, once it is loaded (`examples`); rejects as the
   * model's `ready` does, or `cancelled` once disposed. Data the kernel already checked, and a
   * copy of the URL: nothing that reaches the connection or its workers.
   */
  package(): Promise<{ readonly manifest: Manifest; readonly base: URL }>;
}

/** A feature of the core's own table: its `install` gets the port too. A site's feature never does. */
export interface CoreFeature<Api = unknown> {
  /** Built-in names have no dot. */
  readonly name: string;
  /** Installed first, in order. */
  readonly needs?: readonly (Feature | CoreFeature)[];
  install(host: FeatureHost, core: CorePort): Api;
}

/**
 * The features the core made, by identity. Nothing a page can reach adds to it: no property or
 * symbol of a feature makes it the core's, and a copy of one is not one.
 */
const CORE = new WeakSet<object>();

/** Declares a feature of the core's own: frozen, and known to `use()`, which hands it the port. */
export function coreFeature<F extends CoreFeature | Feature>(feature: F): F {
  CORE.add(Object.freeze(feature));
  return feature;
}

/** Whether `feature` is one the core made with `coreFeature()`. */
export function isCoreFeature(feature: object): boolean {
  return CORE.has(feature);
}
