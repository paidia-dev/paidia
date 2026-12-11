/**
 * What the npm package `paidia` exports (docs/plan.md D35, D82, D135), as data: `npm.ts` writes it
 * into package.json, and `npm-dist.ts` takes from it which sources the package holds. A package
 * that lands later adds one line here.
 *
 * Every script is in `dist/`, one file for each source with its declarations beside it, for a
 * site's bundler. `./cdn/*` is the built elements, which a page loads as they are. No path leads
 * into `dist/kernel/`: the kernel is reached through the entries that hand out a part of it (D111).
 */
export const EXPORTS = {
  ".": "./dist/core/index.js",
  "./core": "./dist/core/index.js",
  "./data": "./dist/data/index.js",
  "./i18n": "./dist/core/i18n.js",
  "./locales/*": { types: "./locales/*.d.ts", default: "./locales/*.js" },
  "./element": "./dist/element/index.js",
  "./element/define": "./dist/element/define.js",
  "./highlight": "./dist/element/highlight-build.js",
  "./items": "./dist/element/items-api.js",
  "./controls": "./dist/element/controls.js",
  "./loader": "./dist/element/loader.js",
  // The one script of a page with no build holds the hashes of `cdn/`, so it is there (D88).
  "./embed": "./cdn/embed.js",
  "./cdn/*": "./cdn/*",
  "./static.css": "./dist/element/static.css",
  "./themes/*.css": "./themes/*.css",
  "./headers": "./dist/headers/index.js",
  "./serve": "./dist/serve/index.js",
  "./build": "./dist/build/index.js",
  "./astro": "./dist/astro/index.js",
  "./astro/Playground.astro": "./dist/astro/Playground.astro",
  "./static": "./dist/static/index.js",
  "./remark": "./dist/markdown/remark.js",
  "./rehype": "./dist/markdown/rehype.js",
  "./markdown-it": "./dist/markdown/markdown-it.js",
  "./vite": "./dist/markdown/vite.js",
  "./precompute": "./dist/build/precompute.js",
  "./exercises": "./dist/conformance/exercises.js",
  "./conformance": "./dist/conformance/index.js",
  // The kernel's Node entry (an engine with an injected launcher, the reader token) only under
  // Node (D111): a browser build of `paidia/testing` never resolves it.
  "./testing": { node: "./dist/testing/node.js", default: "./dist/testing/index.js" },
  "./custom-elements.json": "./dist/element/custom-elements.json",
  "./html-custom-data.json": "./dist/element/html-custom-data.json",
  "./web-types.json": "./dist/element/web-types.json",
  // The wrappers (D87): a framework is an optional peer. `./react/server` is the same file
  // for a server component, under the condition React's bundlers set for one.
  "./react": "./dist/adapters/react/index.js",
  "./react/server": {
    "react-server": "./dist/adapters/react/server.js",
    default: "./dist/adapters/react/server.js",
  },
  "./preact": "./dist/adapters/preact/index.js",
  "./preact/signals": "./dist/adapters/preact/signals.js",
  "./vue": "./dist/adapters/vue/index.js",
  // Svelte libraries ship components as source: the site's build compiles them.
  "./svelte": {
    types: "./dist/adapters/svelte/index.d.ts",
    svelte: "./dist/adapters/svelte/index.js",
    default: "./dist/adapters/svelte/index.js",
  },
  // Solid 2 components, plain JavaScript (written with `Dynamic`, no JSX) (D127).
  "./solid": "./dist/adapters/solid/index.js",
  // Partially compiled by ngc (D127): the site's Angular build links it.
  "./angular": "./dist/adapters/angular/index.js",
  // JSX and template types of the bare elements, for a site that uses no wrapper.
  "./types/solid": { types: "./dist/element/generated/solid.d.ts" },
  "./types/vue": { types: "./dist/element/generated/vue.d.ts" },
  "./types/svelte": { types: "./dist/element/generated/svelte.d.ts" },
};

/** The files an `exports` value names. */
export function targets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(targets);
  return [];
}
