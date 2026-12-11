/**
 * The site's features (docs/plan.md D124), installed on a playground that uses one. `configure`
 * has checked each; a page without any loads none of this. A feature the site wrote is page code
 * like its script: it gets the public model and nothing of the kernel, and cannot change the
 * sandbox.
 */
import { siteSettings } from "../kernel/index.ts";
import type { Feature } from "./model/feature.ts";
import type { PlaygroundOptions } from "./model/types.ts";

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
    siteSettings.features.map(async (site) => {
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
