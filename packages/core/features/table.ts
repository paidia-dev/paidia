/**
 * The core's features, one row each (docs/plan.md D137): its name, when the model loads it, and
 * the import of its chunk. A bundler sees one `import()` per feature, and a reader downloads one
 * when the playground needs it. The facade hands the model these rows and one per site feature
 * (D124); only a feature the core made gets the core's port (`../model/core-port.ts`).
 *
 * The rows are in the order of their names. A feature that loads on a declared condition says it
 * in `when` (which options ask for it, the options' table says: `../options.ts`); one loaded only when
 * something asks for its API (`feature(name)`) says nothing. A row calls nothing as this module loads:
 * a bundle of `createModel()` leaves the table out.
 */
import { preloads } from "../../data/preload.ts";
import {
  canvasAllowed,
  type FeatureDeclarations,
  type Placement,
  settings,
  siteSettings,
} from "../../kernel/index.ts";
import { freeze, own } from "../../protocol/freeze.ts";
import { CANVAS_KIND, declaredFeatures, hasFields, type Manifest } from "../../protocol/index.ts";
import { stepsIn, variantsAt } from "../../protocol/roles.ts";
import type { WorkState } from "../model/core-port.ts";
import type { Feature, FeatureApis } from "../model/feature.ts";
import type { PlaygroundOptions } from "../model/types.ts";
import { asks, asksFor, linksFiles } from "../options.ts";
import { sharedPart } from "../share-address.ts";

/** Where the engine runs, once its connection is made (the kernel's type, which a site's condition reads too). */
export type { Placement };

/**
 * When the model loads a feature by itself: the first condition that holds loads it. The model
 * asks them when the playground is made, after each `update()` and `edit()`, when the engine's
 * connection is made and when the engine is ready; a condition on something not there yet is
 * not asked. The options are the playground's own keys, frozen.
 */
export interface FeatureWhen {
  /** On the options alone. */
  readonly option?: (options: Readonly<PlaygroundOptions>) => boolean;
  /** On the package's manifest, once the connection is made. */
  readonly manifest?: (manifest: Manifest, options: Readonly<PlaygroundOptions>) => boolean;
  /** On where the engine runs, once the connection is made. */
  readonly placement?: (placement: Placement, options: Readonly<PlaygroundOptions>) => boolean;
}

/** A row of the table: the feature named `N` gives `FeatureApis[N]`. */
export interface FeatureRow<N extends keyof FeatureApis = keyof FeatureApis> {
  readonly name: N;
  readonly when: FeatureWhen;
  /**
   * On the options, while the package is not in: its manifest will likely ask for the feature. The chunk is
   * fetched beside the package, not behind it, and installed only once `when` holds (D106).
   */
  readonly ahead?: (options: Readonly<PlaygroundOptions>) => boolean;
  readonly load: () => Promise<Feature<FeatureApis[N]>>;
  /** What the playground's state says of the reader's work while the options ask for the feature and it did not load (D246). */
  readonly missed?: (options: Readonly<PlaygroundOptions>) => WorkState;
}

/** Any row, each with its own name's API. */
export type AnyFeatureRow = { [N in keyof FeatureApis]: FeatureRow<N> }[keyof FeatureApis];

/** A row the model loads from: one of the core's, or one of a site's features (D124). */
export interface LoadableFeature {
  readonly name: string;
  readonly when: FeatureWhen;
  readonly ahead?: FeatureRow["ahead"];
  readonly load: () => Promise<Feature>;
  readonly missed?: (options: Readonly<PlaygroundOptions>) => WorkState;
}

/**
 * The host features (`variants[].features`, D84) the package's first variants declare that the
 * variants at `index` lack: what a reader whose browser runs a fallback does without (D94).
 * Empty at the first variant (it lacks nothing of itself), and for a package whose variants
 * declare the same features.
 */
export function lackedFeatures(manifest: Pick<Manifest, "workers">, index: number): string[] {
  const chosen = variantsAt(manifest, index);
  return [
    ...new Set(
      manifest.workers.flatMap((w, i) =>
        (w.variants[0]?.features ?? []).filter((f) => !chosen[i]?.features?.includes(f)),
      ),
    ),
  ];
}

/** Whether an output of the package asks the reader for something up front (D91, D255). */
const asksInput = (manifest: Manifest) => manifest.outputs.some(hasFields);

export const FEATURES: readonly AnyFeatureRow[] = [
  {
    name: "abbreviations",
    // The package has symbols that a reader types by name (D260).
    when: { manifest: (m) => m.editor?.abbreviations !== undefined },
    load: () => import("./abbreviations.ts").then((m) => m.abbreviations),
  },
  {
    name: "argv",
    // The page's own `argv` and `stdin` reach a run; with `inputs` the `input` feature
    // holds them (D91, D152).
    when: { option: (o) => asksFor("argv", o) && !asks(o, "inputs") },
    load: () => import("./argv.ts").then((m) => m.argv),
  },
  {
    name: "autorun",
    // The page marked it `autorun` (D123): the only playgrounds that load it.
    when: { option: (o) => asksFor("autorun", o) },
    load: () => import("./autorun.ts").then((m) => m.autorun),
  },
  {
    name: "canvas",
    // An output's program may draw on a canvas, and the site lets it (D203). In before the first
    // start, so the host names `canvas` at `initialize`.
    when: {
      manifest: (m) => canvasAllowed() && m.outputs.some((o) => o.kinds.includes(CANVAS_KIND)),
    },
    load: () => import("./canvas.ts").then((m) => m.canvas),
  },
  {
    name: "cells",
    // A cell that builds on others: its document is more than its own code (D92).
    when: { option: (o) => asksFor("cells", o) },
    load: () => import("./cells.ts").then((m) => m.cells),
  },
  {
    name: "checks",
    // The page wrote tests, and an output of the package answers them (D193).
    when: { manifest: (m, o) => Boolean(o.tests) && m.outputs.some((output) => output.tests) },
    load: () => import("./checks.ts").then((m) => m.checks),
  },
  {
    name: "degradations",
    // This browser runs a fallback variant that lacks a feature of the first's: it says which (D94).
    when: { placement: (p) => p.lacks.length > 0 },
    load: () => import("./degradations.ts").then((m) => m.degradations),
  },
  { name: "diff", when: {}, load: () => import("./diff.ts").then((m) => m.diff) },
  { name: "examples", when: {}, load: () => import("./examples.ts").then((m) => m.examples) },
  {
    name: "follow",
    // An output follows the cursor: produced again where it rests (D95).
    when: { manifest: (m) => m.outputs.some((o) => o.follow === "cursor") },
    load: () => import("./follow.ts").then((m) => m.follow),
  },
  {
    name: "hints",
    // The page wrote hints or a solution for an exercise (D172).
    when: { option: (o) => asksFor("hints", o) },
    load: () => import("./hints.ts").then((m) => m.hints),
  },
  {
    name: "input",
    // An output that asks the reader for input up front gets its fields (D91).
    when: { manifest: (m, o) => asks(o, "inputs") && asksInput(m) },
    ahead: (o) => asks(o, "inputs"),
    load: () => import("./input.ts").then((m) => m.input),
  },
  {
    name: "input-live",
    // A worker of the package asks the reader while it runs, in a variant or on the remote (D97,
    // D160). In before the first start, so the host names `input` at `initialize`.
    when: {
      manifest: (m) => m.workers.some((w) => declaredFeatures(w).includes("input")),
    },
    load: () => import("./input-live.ts").then((m) => m.inputLive),
  },
  {
    name: "linked-files",
    // A file beside the code is another playground's program, or what that one shows (D262).
    when: { option: linksFiles },
    load: () => import("./linked-files.ts").then((m) => m.linkedFiles),
  },
  // Loaded by the session when the engine is ready and a server is wanted (D113).
  { name: "lsp", when: {}, load: () => import("./lsp.ts").then((m) => m.lsp) },
  {
    name: "marks",
    // Marks, bands or deleted lines the page declares are drawn from the first frame (D90).
    when: { option: (o) => asksFor("marks", o) },
    load: () => import("./marks.ts").then((m) => m.marks),
  },
  {
    name: "notes",
    // The page's notes, the files beside its code and the text after it, drawn from the first
    // frame (D96); a playground with none of the three never loads it.
    when: { option: (o) => asksFor("notes", o) },
    load: () => import("./notes.ts").then((m) => m.notes),
  },
  {
    name: "preload",
    // The site wants the language ready ahead of the reader (D175): no other playground loads it.
    when: { option: (o) => preloads(o.preload, settings().defaults.preload) !== undefined },
    load: () => import("./preload.ts").then((m) => m.preload),
  },
  {
    name: "remote",
    // A remote the page names, or a worker on the site's remote: asked for the reader first (D93).
    when: {
      option: (o) => asksFor("remote", o),
      placement: (p) => p.remote,
    },
    load: () => import("./remote.ts").then((m) => m.remote),
  },
  {
    name: "session",
    // Playgrounds with one session's name share an environment of the worker (D98).
    when: { option: (o) => asksFor("session", o) },
    load: () => import("./session.ts").then((m) => m.session),
  },
  {
    name: "share",
    when: { option: (o) => asksFor("share", o) },
    load: () => import("./share.ts").then((m) => m.share),
    missed: (o) => (sharedPart(o.id) ? { linkFailed: true } : {}),
  },
  {
    name: "steps",
    // In before the first start, so the host names `checking` at `initialize`.
    when: { manifest: stepsIn },
    load: () => import("./steps.ts").then((m) => m.steps),
  },
  {
    name: "storage",
    when: { option: (o) => asksFor("storage", o) },
    load: () => import("./stored.ts").then((m) => m.storage),
    missed: () => ({ notKept: "failed" }),
  },
];

/**
 * A row for each of the site's features (D124, D153): its conditions are a built-in row's, asked
 * with the same facts as frozen data (`declared`), and a playground whose `features` option names
 * it loads it too; its `load()` is the site's own import, checked by a chunk only a page with some
 * loads.
 */
export function siteRows(): LoadableFeature[] {
  return siteSettings.features.map((site) => {
    const { option, manifest, placement } = site.when;
    return {
      name: site.id,
      when: {
        option: (options) =>
          options.features?.includes(site.id) === true || option?.(declared(options)) === true,
        ...(manifest && { manifest: (m, options) => manifest(m, declared(options)) }),
        ...(placement && {
          placement: (p, options) =>
            placement(freeze({ ...p, lacks: [...p.lacks] }), declared(options)),
        }),
      },
      load: () => SITE.load().then((load) => load(site)),
    };
  });
}

/** The chunk that loads a site's feature and checks what it gave. */
const SITE = { load: () => import("../site-features.ts").then((m) => m.loadSiteFeature) };

/** The options a site's condition does not get: an element, models, a cell table, CodeMirror's objects. */
const LIVE = ["element", "cells", "editorExtensions", "autorun", "dependsOn"] as const;

/**
 * What a playground declares, as a site's condition reads it: plain data, a deep-frozen copy made
 * at each call (a condition cannot leave a change for the next). The element's attributes, not the
 * element; the autorun mark's code, not the element it is near; the ids of the cells it builds on
 * (`null` for a model with none), not the models.
 */
function declared(options: Readonly<PlaygroundOptions>): FeatureDeclarations {
  const { element, autorun, dependsOn } = options;
  const data: Record<string, unknown> = own(options);
  for (const key of LIVE) delete data[key];
  return freeze({
    language: options.language,
    attributes: new Map<string, string>(
      (element?.getAttributeNames() ?? []).map((n) => [n, element?.getAttribute(n) ?? ""]),
    ),
    options: own({
      ...structuredClone(data),
      ...(autorun && { autorun: { code: autorun.code } }),
      ...(dependsOn && {
        dependsOn: dependsOn.map((d) => (typeof d === "string" ? d : (d.id ?? null))),
      }),
    }),
  });
}
