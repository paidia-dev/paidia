/**
 * `@paidia/core/build`: what a site's own build calls (docs/plan.md D68),
 * Node only. The `paidia` command (./cli.ts) runs the same functions.
 *
 *   assemble(dir, source)       a package's manifest from its source spec
 *   assembleSite(options)       a playgrounds directory: blobs, index.json, headers.json
 *   verifySite(site, options)   a site that holds one, as its host serves it
 *   precomputeSite(site, …)     outputs computed at build time (D41)
 *   annotateSite(site, …)       a page's notes answered at build time (D96)
 *   formatFindings(findings)    findings of verifySite as text, failures and warnings first
 *   copyInto(from, site, base)  a playgrounds directory copied into a site's output at a base
 *   joinUrlPath(...parts)       URL paths joined with one slash at each end: `/a/b/`
 *   checkSandboxRecord          the sandbox a directory was built for, against the site's own
 *   inlineScriptHashes          the `sha256-` sources of a page's inline scripts
 *   importMap(url, prefix)      a CDN page's import map and its hash, for `cdnAdditions` (D151)
 *
 * The Astro integration (`@paidia/astro`) builds on these (D148).
 */
export { report as formatFindings } from "../conformance/findings.ts";
export { type AnnotateOptions, annotateSite } from "./annotate.ts";
export { assemble, type ManifestSource } from "./assemble.ts";
export { copyInto, joinBase as joinUrlPath } from "./copy-site.ts";
export { type ImportMap, importMap, inlineScriptHashes } from "./inline-scripts.ts";
export { precomputeSite } from "./precompute.ts";
export { checkSandboxRecord, type SandboxBuild } from "./sandbox-record.ts";
export { assembleSite, type SiteOptions } from "./site.ts";
export { type Check, type Loaded, verifySite, type VerifyOptions } from "./verify.ts";
