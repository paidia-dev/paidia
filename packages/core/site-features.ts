/**
 * The site's features (docs/plan.md D124): what a site feature's row loads (`features/table.ts`,
 * `siteRows()`). `configure` has checked each; a page without any loads none of this. A feature
 * the site wrote is page code like its script: it gets the host alone, nothing of the kernel, and
 * cannot change the sandbox.
 */
import type { siteSettings } from "../kernel/index.ts";
import type { Feature } from "./model/feature.ts";

/**
 * The feature a site's `load()` gives: its default export, its export `feature`, or the module
 * itself, a `Feature` named as the site named it. One that fails is reported (`loadWanted`,
 * `model/hosts.ts`), and the playground's other features still install.
 */
export async function loadSiteFeature(
  site: (typeof siteSettings.features)[number],
): Promise<Feature> {
  const loaded = (await site.load()) as Record<string, unknown> | undefined;
  const feature = (loaded?.["default"] ?? loaded?.["feature"] ?? loaded) as
    | Partial<Feature>
    | undefined;
  if (feature?.name !== site.id || typeof feature.install !== "function")
    throw new TypeError(
      `load() must give a Feature named "${site.id}" (as its default export or as \`feature\`)`,
    );
  return feature as Feature;
}
