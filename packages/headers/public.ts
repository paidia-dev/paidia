/**
 * `@paidia/core/headers` (docs/plan.md D17, D68, D150): what a server or a build script of a site's own
 * needs of a directory's `headers.json`, listed by hand. `index.ts` is every function, for this
 * repository's own tools.
 */
export {
  type HeadersData,
  type Host,
  headersAt,
  mergeCsp,
  pagePolicy,
  type RenderOptions,
  type Rule,
  renderFor,
  rulesFor,
  validateHeadersData,
} from "./index.ts";
