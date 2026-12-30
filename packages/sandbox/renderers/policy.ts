// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the renderers switch changes in a frame's policy (docs/plan.md D273): the frame for a package's
 * renderer that compiles WebAssembly has the renderer frame's policy with `'wasm-unsafe-eval'` in
 * `script-src`. The build writes the document (`build.ts`), and the page makes an inline frame's
 * text from the pinned default document the same way (`page.ts`). The page then draws only in a frame that
 * reports the whole policy `render-wasm` (`../frame/policy.ts`), which this file does not import: the page's
 * first script holds that one, and a chunk that shared it would split it.
 */

/** Where the word goes in a default renderer document: after the script's sources, which the styles' follow. */
const SCRIPT =
  /(<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-[A-Za-z0-9+/=]+' blob:)(; style-src 'unsafe-inline'; )/;

/** The default renderer document `html` with the policy that allows WebAssembly. Its script, pinned by its hash, is the same. */
export function withWasm(html: string): string {
  if (!SCRIPT.test(html)) throw new Error("the document has not the renderer frame's policy");
  return html.replace(SCRIPT, "$1 'wasm-unsafe-eval'$2");
}
