/**
 * The style sheets the build ships (docs/plan.md D130): written readable, with their comments, and
 * minified here with esbuild's CSS transform (MIT; D157 measured Lightning CSS against it). The
 * sheets the elements embed as text (`import css from "./x.css?raw"`) go through `minifyRawCss`; the files (`playground.css`,
 * `static.css`, the theme builder's sheets) through `minifyCss`. Comments go but for the ones that start `/*!`:
 * the markers of the block `unstyled` keeps (`element/common.ts`) are written that way. Rules, their
 * order, `@layer` and selectors such as `:state()` and `:has()` are the source's.
 */
import { transform } from "esbuild";
import type { Plugin } from "vite";

/** `css`, minified. */
export async function minifyCss(css: string): Promise<string> {
  return (await transform(css, { loader: "css", minify: true, legalComments: "inline" })).code;
}

export const minifyRawCss: Plugin = {
  name: "paidia-minify-raw-css",
  async transform(code, id) {
    if (!/\.css\?raw$/.test(id)) return null;
    const match = /^export default ("(?:[^"\\]|\\.)*");?\s*$/s.exec(code);
    if (!match) return null;
    return {
      code: `export default ${JSON.stringify(await minifyCss(JSON.parse(match[1] as string) as string))};`,
      map: null,
    };
  },
};
