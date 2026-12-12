/**
 * The core's features, one row each (docs/plan.md D137): its name, when the model loads it, and
 * the import of its chunk. A bundler sees one `import()` per feature, and a reader downloads one
 * when the playground needs it. Only a feature loaded from this table is the core's own: its
 * `install` also gets the core's port (`../model/core-port.ts`).
 *
 * The rows are in the order of their names. A feature that loads on a declared condition says it
 * in `when`; one loaded only when something asks for its API (`feature(name)`) says nothing.
 */
import type { Manifest } from "../../protocol/index.ts";
import type { CoreFeature } from "../model/core-port.ts";
import type { FeatureApis } from "../model/feature.ts";
import type { EditorRung, PlaygroundOptions } from "../model/types.ts";

/** Where the engine runs, once its connection is made. */
export interface Placement {
  /** A worker of the package runs on the site's remote, or would at the next start (D93, D125). */
  readonly remote: boolean;
  /** The variant of the package's workers this browser runs: 0 is the first, the one with every feature (D94). */
  readonly variant: number;
}

/**
 * When the model loads a feature by itself. Each condition is asked at its own moment, and the
 * first that holds loads it; the options are the playground's own keys, frozen.
 */
export interface FeatureWhen {
  /** Asked when the playground is made and after each `update()`. */
  readonly option?: (options: Readonly<PlaygroundOptions>) => boolean;
  /** Asked once the package is in. */
  readonly manifest?: (manifest: Manifest, options: Readonly<PlaygroundOptions>) => boolean;
  /** Asked when the editor's rung is set or changes (D114). */
  readonly rung?: (rung: EditorRung, options: Readonly<PlaygroundOptions>) => boolean;
  /** Asked when the engine's connection is made, and each time the engine is ready. */
  readonly placement?: (placement: Placement, options: Readonly<PlaygroundOptions>) => boolean;
}

/** A row of the table: the feature named `N` gives `FeatureApis[N]`. */
export interface FeatureRow<N extends keyof FeatureApis = keyof FeatureApis> {
  readonly name: N;
  readonly when: FeatureWhen;
  readonly load: () => Promise<CoreFeature<FeatureApis[N]>>;
}

/** Any row, each with its own name's API. */
export type AnyFeatureRow = { [N in keyof FeatureApis]: FeatureRow<N> }[keyof FeatureApis];

export const FEATURES: readonly AnyFeatureRow[] = [
  { name: "argv", when: {}, load: () => import("./argv.ts").then((m) => m.argv) },
  { name: "autorun", when: {}, load: () => import("./autorun.ts").then((m) => m.autorun) },
  { name: "cells", when: {}, load: () => import("./cells.ts").then((m) => m.cells) },
  {
    name: "degradations",
    when: {},
    load: () => import("./degradations.ts").then((m) => m.degradations),
  },
  { name: "diff", when: {}, load: () => import("./diff.ts").then((m) => m.diff) },
  { name: "examples", when: {}, load: () => import("./examples.ts").then((m) => m.examples) },
  { name: "input", when: {}, load: () => import("./input.ts").then((m) => m.input) },
  { name: "lsp", when: {}, load: () => import("./lsp.ts").then((m) => m.lsp) },
  { name: "marks", when: {}, load: () => import("./marks.ts").then((m) => m.marks) },
  { name: "remote", when: {}, load: () => import("./remote.ts").then((m) => m.remote) },
  { name: "share", when: {}, load: () => import("./share.ts").then((m) => m.share) },
  { name: "storage", when: {}, load: () => import("./stored.ts").then((m) => m.storage) },
];
