/**
 * `marked` as `@codemirror/lsp-client` sees it in the element's build:
 * `packages/element/build.ts` resolves the client's `import "marked"` here (docs/plan.md
 * D110). The client makes its Markdown renderer when the editor's chunk loads and parses
 * only when a server answers in Markdown. This class takes the renderer's options at
 * once and the parser once `loadMarked()` has fetched it, which the library client's
 * start does (`../lsp.ts`): Markdown's parser is off the editor's static path. Until
 * then a Markdown answer shows as escaped text, as the client shows plain text.
 *
 * Elsewhere (the npm package's `core`, the tests) the client imports `marked` itself, and
 * `loadMarked()` only fetches what the bundle already holds.
 */
import type { MarkedExtension, MarkedOptions } from "marked";

type Real = typeof import("marked").Marked;

let real: Real | undefined;
let loading: Promise<void> | undefined;

/** Fetches the parser, once; every `Marked` made before or after then uses it. */
export function loadMarked(): Promise<void> {
  loading ??= import("marked").then((m) => {
    real = m.Marked;
  });
  return loading;
}

const escapeHtml = (text: string) =>
  text.replace(/[\n<&]/g, (ch) => (ch === "\n" ? "<br>" : ch === "<" ? "&lt;" : "&amp;"));

export class Marked {
  readonly #extensions: MarkedExtension[];
  #parser: InstanceType<Real> | undefined;

  constructor(...extensions: MarkedExtension[]) {
    this.#extensions = extensions;
  }

  parse(text: string, options?: MarkedOptions): string {
    if (real === undefined) return escapeHtml(text);
    this.#parser ??= new real(...this.#extensions);
    return this.#parser.parse(text, { ...options, async: false }) as string;
  }
}
