/**
 * The inline scripts a site's pages carry that its framework does not hash, as `sha256-` sources
 * of a policy (docs/plan.md D68): the Astro integration's `inlineScripts`, such as the hydration
 * script `@astrojs/solid-js` injects. Exported from `@paidia/core/build` (D148).
 *
 * `importMap` is the import map of a page that loads the elements from a CDN, with its hash
 * (D151): `paidia headers --importmap` prints it, and `cdnAdditions` of `packages/headers` takes it.
 */
import { createHash } from "node:crypto";
import { array, formatIssues, refine, string, validate } from "../protocol/schema.ts";

/** A hash as a policy's `script-src` takes it: the only source this writes. */
const SHA256 = /^sha256-[A-Za-z0-9+/]{43}=$/;

/**
 * A script's text or its `sha256-` hash; never its element, a source or another hash, which a
 * policy would read as something else or not at all. A text holds no carriage return: the HTML
 * parser makes it a line feed, so the browser's hash would not be this one.
 */
const INLINE_SCRIPTS = array(
  refine(string({ minLength: 1 }), (text) => {
    if (SHA256.test(text)) return undefined;
    const first = text.trimStart().split(/\s/, 1)[0] ?? "";
    return /^sha\d+-/i.test(first)
      ? "a hash is sha256- and 44 characters of base64"
      : /^'[^'\s]*'$|^nonce-/i.test(first)
        ? "a script's text or its sha256- hash, not a source of the policy"
        : text.includes("\r")
          ? "a script's text without a carriage return: the HTML parser makes it a line feed, and the hash would not match"
          : /<\/?script\b/i.test(text)
            ? "the script's text, not its <script> element"
            : undefined;
  }),
);

/**
 * The `sha256-` source of each of `scripts`: a hash as given, a text hashed. Anything else throws
 * a TypeError whose message starts with `label` (the option it came from).
 */
export function inlineScriptHashes(scripts: unknown, label = "inlineScripts"): string[] {
  const checked = validate(INLINE_SCRIPTS, scripts);
  if (!checked.ok) throw new TypeError(`${label}: ${formatIssues(checked.issues)}`);
  return checked.value.map((text) =>
    SHA256.test(text) ? text : `sha256-${createHash("sha256").update(text).digest("base64")}`,
  );
}

/** What `importMap` gives. */
export interface ImportMap {
  /** The map's JSON, as it stands between the tags. */
  text: string;
  /** The element the page puts in its `<head>`, before its first module script. */
  element: string;
  /** The map's source for the page's `script-src`: `'sha256-…'` of `text`. */
  hash: string;
}

/**
 * The import map of a page that loads the elements from a CDN (D151): the core package's name
 * mapped to its URL there, `packageRoot` (as `https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/`).
 * `prefix` is the specifier by which the modules of `cdn/mapped/` import each other, as its
 * `chunks.json` records it (`@paidia/core/cdn/mapped/`); the map's key is the package's name it
 * begins with. The loader refuses a page without the map. One spelling, so the page's policy
 * names one hash: an inline map is an inline script.
 */
export function importMap(packageRoot: string, prefix: string): ImportMap {
  let url: URL;
  try {
    url = new URL(packageRoot);
  } catch {
    throw new TypeError(
      `the import map needs the package's absolute URL on the CDN, not ${packageRoot}`,
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new TypeError(`the import map needs an http(s) URL of the package, not ${packageRoot}`);
  if (url.search !== "" || url.hash !== "" || url.username !== "" || url.password !== "")
    throw new TypeError(
      `the import map needs the package's URL without a query, a fragment or credentials, not ${packageRoot}`,
    );
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  const key = /^(@[^/]+\/)?[^/]+\//.exec(prefix)?.[0];
  if (key === undefined) throw new TypeError(`${prefix} begins with no package name`);
  const text = JSON.stringify({ imports: { [key]: url.href } });
  return {
    text,
    element: `<script type="importmap">${text}</script>`,
    hash: `'sha256-${createHash("sha256").update(text).digest("base64")}'`,
  };
}
