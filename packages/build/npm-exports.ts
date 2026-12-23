/**
 * What the npm package `@paidia/core` exports (docs/plan.md D35, D82, D135, D148), as data:
 * `npm.ts` writes it into package.json, and `npm-dist.ts` takes from it which sources the package
 * holds. A subpath added later is one line here. The framework packages' exports are their rows of
 * `PACKAGES` (`npm-common.ts`).
 *
 * Every script is in `dist/`, one file for each source with its declarations beside it, for a
 * site's bundler. `./embed` is the one file of `cdn/` that an export names: a page loads `cdn/` by
 * its URL, never through a resolver (D148). No export is a pattern: a resolver that takes `..` in
 * a pattern's match (esbuild does) reached any file through one, `dist/kernel/` too. The
 * catalogues and the theme presets are named one by one (`coreExports`). No path leads into
 * `dist/kernel/`: the kernel is reached through the entries that hand out a part of it (D111).
 *
 * A subpath whose script imports a module of Node's (`./serve`, `./build`, `./vite`, the Markdown
 * plugins, `./precompute`, `./exercises`, `./testing`, the kernel's Node entries) has the `node`
 * condition and no `default`, with `types` first: a browser build cannot resolve it, and
 * `npm-check.ts` fails for one that imports `node:` and has a `default`.
 */
export const EXPORTS = {
  ".": "./dist/core/index.js",
  // The same names as `@paidia/data`, from the core's own copy of the modules its model uses.
  "./data": "./dist/data/index.js",
  "./i18n": "./dist/core/i18n.js",
  "./element": "./dist/element/index.js",
  "./element/define": "./dist/element/define.js",
  "./highlight": "./dist/element/highlight-build.js",
  "./items": "./dist/element/items-api.js",
  "./controls": "./dist/element/controls.js",
  "./shared": "./dist/core/shared.js",
  "./loader": "./dist/element/loader.js",
  // The one script of a page with no build holds the hashes of `cdn/`, so it is there (D88).
  "./embed": "./cdn/embed.js",
  // The framed embed's client (D101); `cdn/embed-frame.js` is the same for a page with no build.
  "./embed-frame": "./dist/element/embed-frame.js",
  "./static.css": "./dist/element/static.css",
  "./headers": "./dist/headers/index.js",
  "./serve": { types: "./dist/serve/index.d.ts", node: "./dist/serve/index.js" },
  "./build": { types: "./dist/build/index.d.ts", node: "./dist/build/index.js" },
  "./static": "./dist/static/index.js",
  "./remark": { types: "./dist/markdown/remark.d.ts", node: "./dist/markdown/remark.js" },
  // The transform `@paidia/astro` is built on; outside the semver guarantee (D150).
  "./fences": { types: "./dist/markdown/fences.d.ts", node: "./dist/markdown/fences.js" },
  "./rehype": { types: "./dist/markdown/rehype.d.ts", node: "./dist/markdown/rehype.js" },
  "./markdown-it": {
    types: "./dist/markdown/markdown-it.d.ts",
    node: "./dist/markdown/markdown-it.js",
  },
  "./vite": { types: "./dist/markdown/vite.d.ts", node: "./dist/markdown/vite.js" },
  "./precompute": { types: "./dist/build/precompute.d.ts", node: "./dist/build/precompute.js" },
  "./exercises": {
    types: "./dist/conformance/exercises.d.ts",
    node: "./dist/conformance/exercises.js",
  },
  // The kernel's Node entry (an engine with an injected launcher; in `./testing/node`, also the
  // reader token) under Node alone (D111, D148): no `default`, so a browser build cannot resolve
  // it, and `types` first, so a type checker finds them under `moduleResolution: bundler` as
  // under `nodenext`. The conformance kit drives workers under Node.js and nowhere else.
  "./conformance": {
    types: "./dist/conformance/index.d.ts",
    node: "./dist/conformance/index.js",
  },
  // The browser tests' helpers: a test server under Node, no kernel.
  "./testing": { types: "./dist/testing/index.d.ts", node: "./dist/testing/index.js" },
  "./testing/node": { types: "./dist/testing/node.d.ts", node: "./dist/testing/node.js" },
  "./custom-elements.json": "./dist/element/custom-elements.json",
  "./html-custom-data.json": "./dist/element/html-custom-data.json",
  "./web-types.json": "./dist/element/web-types.json",
} as const;

/**
 * Every export of the core: `EXPORTS`, with a subpath for each message catalogue
 * (`./locales/<tag>`, `locales/<tag>.json` of the repository) after `./i18n`, and for each theme
 * preset (`./themes/<name>.css`, `packages/themes/css/`) after `./static.css`.
 */
export function coreExports(
  tags: readonly string[],
  themes: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(EXPORTS)) {
    out[key] = value;
    if (key === "./i18n")
      for (const tag of [...tags].sort())
        out[`./locales/${tag}`] = {
          types: `./locales/${tag}.d.ts`,
          default: `./locales/${tag}.js`,
        };
    if (key === "./static.css")
      for (const name of [...themes].sort()) out[`./themes/${name}`] = `./themes/${name}`;
  }
  return out;
}

/** The files an `exports` value names. */
export function targets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(targets);
  return [];
}
