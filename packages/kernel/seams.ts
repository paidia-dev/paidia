/**
 * What a site adds to the framework (docs/plan.md D124): item views, features and CodeMirror
 * extensions. All three are the site's own page code, registered from its own script by name;
 * none can lower a sandbox switch, reach a port or a frame, or be named by content.
 *
 * An item view draws one of the site's own kinds. The kernel is the gate between the item and the
 * view: the item's data is checked against the schema the site gave, the item is copied and frozen,
 * and an item from foreign code (a share link, another user's program) or a foreign package never
 * reaches the view (D109 row 8, D115). A refused item is drawn the built-in way.
 */
import type { Item, Schema } from "../protocol/index.ts";

/** A registered view, opaque to the kernel: the view package calls it. */
export interface SiteItemView {
  readonly kind: string;
  readonly schema: Schema<unknown>;
  readonly view: unknown;
}

const views = new Map<string, SiteItemView>();

/**
 * A package's own kind, `application/vnd.<package>.<name>+json` (the protocol's `customKind`,
 * copied: this module stays out of the protocol's validators). `playground` is the framework's.
 */
const CUSTOM = /^application\/vnd\.[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*\+json$/;
const isCustom = (kind: string): boolean =>
  kind.length <= 128 && CUSTOM.test(kind) && !kind.startsWith("application/vnd.playground.");

/**
 * Registers `view` for `kind`, checking its items with `schema`. A `TypeError` for a kind that is
 * built in, `text/html`, or not a package's own (`application/vnd.<package>.<name>+json`), for no
 * schema, and for a second view of one kind.
 */
export function defineItemKind(kind: string, schema: Schema<unknown>, view: unknown): void {
  const bad = (what: string): never => {
    throw new TypeError(`defineItemView: ${what}`);
  };
  if (typeof kind !== "string") bad("kind is a string");
  if (!isCustom(kind))
    bad(
      `${JSON.stringify(kind)} is not a kind of your own (text/html and the framework's kinds are drawn by the framework): it looks like application/vnd.acme.chart+json`,
    );
  if (
    typeof schema !== "object" ||
    schema === null ||
    typeof (schema as Partial<Schema<unknown>>).check !== "function"
  )
    bad("a schema is required: it checks the item's data before the view sees it");
  if (typeof view !== "function") bad("view is a function: view(host, item, ctx)");
  if (views.has(kind)) bad(`${JSON.stringify(kind)} has a view already`);
  views.set(kind, Object.freeze({ kind, schema, view }));
}

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};

const warned = new Set<string>();

/**
 * The site's view for `item` and the item it may see, or nothing: the item is of no registered
 * kind, `owned` is false (foreign code or a foreign package), or its data fails the schema (said once
 * in the console per kind). The item is a frozen copy.
 */
export function siteItemView(
  item: Item,
  owned: boolean,
): { view: unknown; item: Item } | undefined {
  const found = views.get(item.kind);
  if (!found || !owned || item.op === "clear") return undefined;
  const issues: { path: string; message: string }[] = [];
  try {
    if (!found.schema.check(item.data, "data", issues)) {
      if (!warned.has(item.kind)) {
        warned.add(item.kind);
        console.error(
          `defineItemView: an item of ${item.kind} does not fit its schema (${issues
            .slice(0, 3)
            .map((i) => `${i.path}: ${i.message}`)
            .join("; ")}): it is drawn the built-in way`,
        );
      }
      return undefined;
    }
  } catch {
    // A schema that throws (a tree nested too deeply) refuses the item.
    return undefined;
  }
  return { view: found.view, item: deepFreeze(structuredClone(item)) };
}

/** A site's feature (D124): which playgrounds use it, and how its module loads. */
export interface SiteFeature {
  readonly id: string;
  readonly when: (declarations: FeatureDeclarations) => boolean;
  readonly load: () => Promise<unknown>;
}

/** What a playground declares, for a site feature's `when`: plain data, nothing live. */
export interface FeatureDeclarations {
  /** The package id or alias the playground asks for. */
  readonly language: string;
  /** The element's attributes by name (empty for a playground made in script). */
  readonly attributes: ReadonlyMap<string, string>;
}

const features = new Map<string, SiteFeature>();
const FEATURE_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/**
 * Checks the site's features by id (a dot in it, so no built-in's is taken) and returns the call
 * that registers them, so `configure` changes nothing when any value is refused.
 */
export function checkFeatures(given: unknown): () => void {
  const bad = (what: string): never => {
    throw new TypeError(`configure({ features }): ${what}`);
  };
  if (typeof given !== "object" || given === null || Array.isArray(given))
    bad("expected an object of feature id to { when, load }");
  const next: SiteFeature[] = [];
  for (const [id, spec] of Object.entries(given as Record<string, unknown>)) {
    if (!FEATURE_ID.test(id))
      bad(`${JSON.stringify(id)} needs a dot, like "acme.grader": built-in names have none`);
    if (features.has(id)) bad(`${JSON.stringify(id)} is registered already`);
    const { when, load } = (spec ?? {}) as Record<string, unknown>;
    if (typeof when !== "function" || typeof load !== "function")
      bad(
        `${id}: expected { when(declarations): boolean, load(): Promise<feature> }, where load is a lazy import`,
      );
    next.push(Object.freeze({ id, when, load } as SiteFeature));
  }
  return () => {
    for (const feature of next) features.set(feature.id, feature);
  };
}

/** The site's features, in the order registered. */
export const siteFeatures = (): readonly SiteFeature[] => [...features.values()];

/**
 * CodeMirror extensions of the site (D124): given as they are, or as a lazy import of a module
 * whose default export or whose `extensions` are them. The kernel holds them opaque; the editor
 * resolves them. Only a bundler that shares the framework's own CodeMirror can use them.
 */
export type EditorExtensionsSource = readonly unknown[] | (() => Promise<unknown>);

let extensions: EditorExtensionsSource | undefined;

/** Checks the site's extensions and returns the call that registers them. */
export function checkEditorExtensions(given: unknown): () => void {
  if (!Array.isArray(given) && typeof given !== "function")
    throw new TypeError(
      "configure({ editorExtensions }): expected an array of CodeMirror extensions, or a function that imports a module of them",
    );
  const next = Object.freeze(Array.isArray(given) ? [...given] : given) as EditorExtensionsSource;
  return () => {
    extensions = next;
  };
}

export const siteEditorExtensions = (): EditorExtensionsSource | undefined => extensions;
