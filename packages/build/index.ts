/**
 * `@paidia/core/build`: what a language's and a site's own build call (docs/plan.md D68),
 * Node only. The `paidia` command (./cli.ts) runs the same functions.
 *
 *   packageLanguage(from, out)  a language package from its source, as `paidia package` builds it
 *   assembleSite(options)       a playgrounds directory: blobs, index.json, headers.json
 *   verifySite(site, options)   a site that holds one, as its host serves it
 *   buildPages(site, options)   the playgrounds of a built site's pages, finished (D195)
 *   formatFindings(findings)    findings of verifySite as text, failures and warnings first
 *   copyInto(from, site, base)  a playgrounds directory copied into a site's output at a base
 *   policiesFirst(site)         the pages' meta policies moved to where a host with no headers needs them
 *   joinUrlPath(...parts)       URL paths joined with one slash at each end: `/a/b/`
 *   checkSandboxRecord          the sandbox a directory was built for, against the site's own
 *   inlineScriptHashes          the `sha256-` sources of a page's inline scripts
 *   importMap(url, prefix)      a CDN page's import map and its hash, for `cdnAdditions` (D151)
 *
 * The Astro integration (`@paidia/astro`) builds on these (D148).
 */
export { report as formatFindings } from "../conformance/findings.ts";
export { type AssembleOptions, type ManifestSource, packageLanguage } from "./assemble.ts";
export { copyInto, joinBase as joinUrlPath } from "./copy-site.ts";
export { type ImportMap, importMap, inlineScriptHashes } from "./inline-scripts.ts";
export { buildPages, type PagesOptions, type PagesReport, type PagesStep } from "./pages.ts";
export { type PoliciesFirst, policiesFirst } from "./policy-first.ts";
export { checkSandboxRecord, type SandboxBuild } from "./sandbox-record.ts";
export { assembleSite, type SiteOptions } from "./site.ts";
export { type Check, type LoadedSite, verifySite, type VerifyOptions } from "./verify.ts";
