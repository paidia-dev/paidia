/**
 * What a site adds to the framework besides item views (docs/plan.md D124): features and
 * CodeMirror extensions, registered from its own script by `configure`; none can lower a sandbox
 * switch, reach a port or a frame, or be named by content.
 */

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
