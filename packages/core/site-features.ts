/**
 * The site's features (docs/plan.md D124), checked and installed when a page first has some:
 * `configure({ features })` only keeps what it was given, so a page without any loads none of
 * this. A feature the site wrote is page code like its script: it gets the public model and
 * nothing of the kernel, and cannot change the sandbox.
 */
import { siteSettings } from "../kernel/index.ts";
import type { Feature } from "./model/feature.ts";
import type { PlaygroundOptions } from "./model/types.ts";

interface SiteFeature {
  readonly id: string;
  readonly when: (declarations: unknown) => boolean;
  readonly load: () => Promise<unknown>;
}

/** An id with a dot, so no built-in's is taken; `paidia.` is the framework's. */
const FEATURE_ID = /^(?!paidia\.)[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/** The features `configure` was given: a refused one is said in the console and left out. */
function declared(given: readonly unknown[]): SiteFeature[] {
  const found = new Map<string, SiteFeature>();
  const bad = (what: string): void => console.error(`configure({ features }): ${what}`);
  for (const group of given) {
    if (typeof group !== "object" || group === null || Array.isArray(group)) {
      bad("expected an object of feature id to { when, load }");
      continue;
    }
    for (const [id, spec] of Object.entries(group)) {
      if (!FEATURE_ID.test(id))
        bad(`${JSON.stringify(id)} needs a dot, like "acme.grader": built-in names have none`);
      else if (found.has(id)) bad(`${JSON.stringify(id)} is registered already`);
      else {
        const { when, load } = (spec ?? {}) as Record<string, unknown>;
        if (typeof when !== "function" || typeof load !== "function")
          bad(
            `${id}: expected { when(declarations): boolean, load(): Promise<feature> }, where load is a lazy import`,
          );
        else found.set(id, Object.freeze({ id, when, load }) as SiteFeature);
      }
    }
  }
  return [...found.values()];
}

/**
 * Installs on `model` the site's features whose `when(declarations)` says yes (a `when` that
 * throws is no): each is what its `load()` imports, a `Feature` of that name. One that fails is
 * said in the console and the rest still install. Resolves to a feature of no members that the
 * model installs itself, so that its `ready` and its editor wait for these.
 */
export async function installSiteFeatures(
  model: { use(feature: Feature): unknown },
  options: PlaygroundOptions,
): Promise<Feature> {
  const element = options.element;
  const declarations = Object.freeze({
    language: options.language,
    attributes: new Map<string, string>(
      (element?.getAttributeNames() ?? []).map((n) => [n, element?.getAttribute(n) ?? ""]),
    ),
  });
  await Promise.all(
    declared(siteSettings.features).map(async (site) => {
      let uses = false;
      try {
        uses = site.when(declarations) === true;
      } catch (error) {
        console.error(`the feature ${site.id}: when() threw:`, error);
      }
      if (!uses) return;
      try {
        const loaded = (await site.load()) as Record<string, unknown> | undefined;
        const feature = (loaded?.["default"] ?? loaded?.["feature"] ?? loaded) as
          | Partial<Feature>
          | undefined;
        if (feature?.name !== site.id || typeof feature.install !== "function")
          throw new TypeError(
            `the feature ${site.id}: load() must give a Feature named "${site.id}" (as its default export or as \`feature\`)`,
          );
        model.use(feature as Feature);
      } catch (error) {
        console.error(`the feature ${site.id} did not load:`, error);
      }
    }),
  );
  return { name: "paidia.site", install: () => ({}) };
}
