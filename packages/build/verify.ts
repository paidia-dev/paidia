/**
 * Checks a playgrounds directory alone (`verifySite(directory)`: the files, with no site around
 * them), or a site that holds one, as its host will serve
 * it (docs/plan.md D68): `verifySite(siteDir, { base, host, online })`, `paidia
 * verify`, `lib.checkSite`. It reads the site's final header file and applies
 * it as the host does, with no server: by the matcher `paidia serve` uses
 * (`headersAt` of packages/headers), in the host's own order (./header-readings.ts):
 *
 *   - `index.json`, `headers.json` and every manifest are valid; the index gives
 *     each package its manifest's id and aliases, and no two share one;
 *   - every file that the build wrote is there and unchanged, by its `files.json`
 *     (./built-files.ts, D217), and has the hash that the index or a manifest names it with; a file
 *     that no build wrote is a warning;
 *   - no file in the site is over 25 MiB (what Cloudflare Workers static assets take); with the
 *     host `none` a site over 1 GB in all, what GitHub Pages takes, is a warning (D257);
 *   - each message catalogue and each file of titles that `index.json` lists is sound (D81, D205);
 *   - each frame document exists, and is served, at its path with and without
 *     `.html` and on every host but `none`, with the header policy the build gives
 *     its kind: its own document's policy with `sandbox allow-scripts` and the
 *     `frame-ancestors` asked for, and the Permissions-Policy that denies every
 *     feature, the renderer's also with the Connection-Allowlist that opens no connection
 *     (D232); the framed embed's page the same, with its own policy. What is
 *     expected comes from the documents, never from `headers.json`;
 *   - each frame document is the framework's: named by its content and headers, one inline
 *     script that its policy pins by hash, the exact policy of its kind, and no
 *     other element (the page opens only the elements' own frames, D68);
 *   - what is cached and for how long is what the build says, for each document and one file of each
 *     of its rules: a header sent twice is one list (RFC 9110, 5.3), and a directive in it that
 *     says the opposite fails, whichever of the two a cache would follow;
 *   - each package has a variant that can run there: one whose every variant needs `threads` fails
 *     where no isolated frame is served (D160);
 *   - nothing detaches a header a host reserves, and the header file is
 *     within the host's rule and line limits and holds no pattern the host does not take;
 *   - the pages that hold a playground allow, in their own policy (a header
 *     or a meta element), the sources `headers.json` lists for pages, and
 *     limit where a frame loads from: `frame-src` (or `child-src`, or
 *     `default-src`) without `*`, a scheme alone or a host `*`; a page with
 *     no policy at all is a warning, and one that cannot be read as a browser
 *     reads it fails, with the reason (`readPage`). A page that shows no playground in its HTML is
 *     judged where the caller names it (`page`); a site none of whose pages is judged is a warning;
 *   - one of those pages that is sent the headers which isolate a page whole gets both, and the
 *     directory has frames that load there (D160).
 *
 * `cloudflare` and `netlify` read `_headers`. `vercel` and `firebase` read one JSON file of the whole site, which lies
 * outside of it (`hostFile`, ./site-file.ts, D254): it must hold the directory's rules as the build gives them, and what
 * is sent is judged as with them in it. `nginx`, `caddy` and `apache` send the pages'
 * headers from the server's own configuration, so there is no header file to apply here, and the
 * one `paidia headers` renders for them (`SERVER_FILES`: `headers/nginx.conf`, `headers/Caddyfile`,
 * `.htaccess` in the directory) must be the one `headers.json` renders for the base.
 *
 * `none` is a host that sends no headers (GitHub Pages; D75). It needs no
 * header file and demands none. Instead each page that holds a playground
 * carries its policy as a `<meta http-equiv="Content-Security-Policy">`
 * that is the first element of its `<head>` (a `<meta charset>` may come
 * before it), and none of that policy's directives is one a meta policy
 * ignores (`frame-ancestors`, `report-uri`, `report-to`, `sandbox`).
 *
 * In every mode each frame document carries its own meta policy, first in its
 * `<head>`, with `default-src 'none'` and no network source: that is what
 * keeps a frame without network when a host sends no header. A directory built
 * with `sandbox.network` (D105) also has frames for the list, `frame/network/<policy>/`,
 * whose `connect-src` is exactly the list recorded in `index.json`, in the document and
 * in the header, and no `*`; the default frames keep no network source.
 *
 * With `online`, an origin, the same checks read what the live site answers in place of the header
 * file (./online.ts): the headers of each frame document, the framed embed's page and each page
 * that holds a playground, and a page's HTML. The documents and `index.json` must be the
 * directory's, byte for byte, and the documents sent as HTML; a script that something in front of the
 * site adds to a document is a warning, since the document's policy refuses it.
 *
 * With `remote`, the address of the site's remote, it asks that what it serves (`GET info`): it must
 * hold the site's build of each package that only a remote runs, and the pages' policies must let
 * them connect to it (D71).
 *
 * Each check is a function of the loaded site that returns findings, an entry of `CHECKS`; those of
 * `DIRECTORY_CHECKS` read the directory's files alone.
 *
 * `paidia verify` (./cli.ts) runs it; so do `lib.checkPlaygrounds`, `lib.checkSite` and the Astro
 * integration.
 */
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, join, posix, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Finding } from "../protocol/finding.ts";
import type { FrameHeaders } from "../sandbox/node.ts";
import { ISOLATION_HEADERS } from "../sandbox/threads/build.ts";
import {
  type HeadersData,
  type Host,
  HOSTS,
  headersAt,
  hasSiteFile,
  headersData,
  NO_DETACH,
  normaliseBase,
  renderFor,
  type RenderOptions,
  type Rule,
  rulesFor,
  SERVER_FILES,
  SITE_FILES,
  validateHeadersData,
} from "../headers/index.ts";
import { type Catalogue, checkCatalogue } from "../data/messages.ts";
import { strayTitles } from "../data/titles.ts";
import {
  blobName,
  type DirectoryIndex,
  formatIssues,
  hashedFiles,
  l10nFile,
  type Manifest,
  manifestSchema,
  needsThreads,
  validate,
  validateIndex,
} from "../protocol/index.ts";
import { drawsOutput } from "../sandbox/frame/draws-output.ts";
import { FRAME_HEADERS, policyMatches, type PolicyKind } from "../sandbox/frame/policy.ts";
import { connectSrc } from "../sandbox/network/policy.ts";
import { connectProblem } from "../sandbox/network/verify.ts";
import { findingsOf, summaryOf } from "../sandbox/node.ts";
import { MAX_FILE_BYTES } from "./assemble.ts";
import { changesSince, FILES, filesIn, writtenIn } from "./built-files.ts";
import { count, some } from "./count.ts";
import { headOf, policyOf } from "./head.ts";
import { besidePackage } from "./output.ts";
import { type Reading as FileReading, readAt, readingsOf } from "./header-readings.ts";
import { type ElementNode, elementsIn, isElement, parse, Unreadable } from "./html.ts";
import {
  askRemote,
  askSite,
  ORIGIN,
  OutOfTime,
  REMOTE_ADDRESS,
  remoteAddress,
  siteOrigin,
  withoutSecrets,
} from "./online.ts";
import { aliasesDiffer, embedPageDocument } from "./site.ts";
import { readRules, readSiteFile, type SiteFile, siteFileFindings } from "./site-file.ts";
import { pieces } from "./stored-files.ts";

export interface VerifyOptions
  extends Pick<RenderOptions, "frameAncestors" | "xFrameOptions" | "embedAncestors" | "threads"> {
  /**
   * The URL path under which the site serves the playgrounds directory. Without it `siteDir` is the
   * playgrounds directory itself, whose files alone are checked: no other option goes with that.
   */
  base?: string;
  /**
   * The directory's path in `siteDir`, when it is not `base` (a site served
   * under a prefix, as `/sub/`, keeps the directory at `paidia/`).
   */
  directory?: string;
  /** Default `cloudflare`. `none`: a host that sends no headers. */
  host?: Host;
  /**
   * With the host `vercel` or `firebase`: the site's own file that holds its header rules, which lies outside of
   * `siteDir` (default `vercel.json` or `firebase.json` in the working directory).
   */
  hostFile?: string;
  /**
   * The origin of the live site (`https://example.org`): what it answers is read in place of the
   * header file, which may then be absent. Only `GET` requests, to that origin alone.
   */
  online?: string;
  /**
   * Pages to judge as if they had a playground, each a file's path in `siteDir` (`play/index.html`):
   * those on which only a script makes one, which their HTML does not say. An error where one is not there.
   */
  page?: readonly string[];
  /** The address of the site's remote (`wss://…`), which is asked for the engines it serves. */
  remote?: string;
  /**
   * The site's origin, where `online` does not say it: the `'self'` of a page's policy lets the page
   * reach a remote there.
   */
  origin?: string;
}

/** The headers sent at a path, by name. */
type Sent = Readonly<Record<string, string>>;

/** One path of the site, with what is sent there: by the header file, or online by the server. */
export interface Served {
  /** The URL path. */
  path: string;
  /** Undefined where the site's files do not say (a page's, in `SERVER_FILES`) or no answer came. */
  headers: Sent | undefined;
  /** The host's product that reads the header file so, where its products differ at this path. */
  product?: string;
  /** Why it cannot be judged: online, the answer is not this document; a page is not read. */
  problem?: string | undefined;
}

/** A frame document or the framed embed's page, at one of its paths. */
export interface ServedDocument extends Served {
  name: string;
  /** The headers that must be the ones the build gives it. */
  guarded: readonly string[];
  /** Online: the answer is the document with one script more, which its policy refuses. */
  added?: boolean;
}

/** A page that holds a playground, or that the caller named. */
export interface ServedPage extends Served {
  /** The policies of its head's meta elements. */
  metas: readonly string[];
  /** The one its head begins with. */
  first: string | undefined;
  /** Whether it writes a `<meta>` policy where a browser enforces none: in its body or a `<template>`. */
  stray: boolean;
  /** Whether code runs on it: false where it holds only `<paidia-output>`s, which show items the page gives. */
  runs: boolean;
  /** The languages its HTML names for that code. */
  languages: readonly string[];
  /** What the site's header file sets there, where there is one and its host reads it one way. */
  file: Sent | undefined;
}

/** What the checks share: the loaded site. */
export interface LoadedSite {
  site: string;
  /** The playgrounds directory. */
  dir: string;
  base: string;
  /** The URL path of the site's root (`/`, or the prefix it is served under). */
  prefix: string;
  host: Host;
  options: VerifyOptions;
  index: DirectoryIndex;
  data: HeadersData;
  /** The JSON file that holds the whole site's rules, joined with the directory's, where the host has one. */
  siteFile: SiteFile | undefined;
  /** `build`: the hash of its manifest, by which a remote knows it. */
  manifests: { path: string; manifest: Manifest; build: string }[];
  /** Empty where nothing says what they are sent with (`none`, or no header file). */
  documents: readonly ServedDocument[];
  /** `index.json` and one file of each other rule, for how it is cached (`cachingCheck`). */
  cached: readonly Served[];
  pages: readonly ServedPage[];
  /** How many more pages the site has: their HTML shows no playground, and nobody named them. */
  others: number;
}

/** The site's files, before what is sent for them is known. */
type Files = Omit<LoadedSite, "documents" | "cached" | "pages" | "others">;

export type Check = (loaded: LoadedSite) => Promise<Finding[]> | Finding[];

/** Rule and line limits of the hosts that have them (Cloudflare's `_headers`). */
const LIMITS: Partial<Record<Host, { rules: number; line: number }>> = {
  cloudflare: { rules: 100, line: 2000 },
};

/** Patterns a host's `_headers` does not take, and what it does (docs/plan.md D142, read 2026-12-22). */
const REFUSED: Partial<Record<Host, readonly (readonly [RegExp, string])[]>> = {
  cloudflare: [[/\*.*\*/, "one * in a pattern"]],
  netlify: [
    [/[^/]:[A-Za-z]/, "a placeholder only at the start of a segment"],
    [/\/:[A-Za-z][^/]*\*/, "no * beside a placeholder in one segment"],
  ],
};

/** The two headers by which a site isolates a page whole. */
const COOP = "Cross-Origin-Opener-Policy";
const COEP = "Cross-Origin-Embedder-Policy";

/** Headers a host refuses to have detached, or answers with a joined value (docs/plan.md D17). */
const RESERVED = ["x-content-type-options"];

const ok = (check: string, message?: string): Finding => ({
  check,
  ok: true,
  ...(message ? { message } : {}),
});
const fail = (check: string, message: string): Finding => ({ check, ok: false, message });
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** A path as a finding names it. */
const placeOf = ({ path, product }: Served): string =>
  product === undefined ? path : `${path} on ${product}`;

// ---- the header file, as a host reads it -----------------------------------

/** One `_headers` block: a path pattern, then what it detaches and sets. */
export interface HeaderBlock extends Rule {
  /** The block's line number, from 1. */
  line: number;
}

/** Parses a `_headers` file (Cloudflare's and Netlify's syntax); host patterns are skipped. */
export function parseHeadersFile(text: string): { blocks: HeaderBlock[]; longest: number } {
  const blocks: HeaderBlock[] = [];
  let current: HeaderBlock | undefined;
  let longest = 0;
  const lines = text.split("\n");
  for (const [i, line] of lines.entries()) {
    longest = Math.max(longest, line.length);
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      // A pattern naming a host (`https://…`) is no path rule.
      current = line.startsWith("/")
        ? { pattern: line.trim(), detach: [], set: {}, line: i + 1 }
        : undefined;
      if (current) blocks.push(current);
      continue;
    }
    if (!current) continue;
    const body = line.trim();
    if (body.startsWith("!")) current.detach.push(body.slice(1).trim());
    else {
      const colon = body.indexOf(":");
      if (colon <= 0) continue;
      const name = body.slice(0, colon).trim();
      const value = body.slice(colon + 1).trim();
      // The same name twice in a block joins, as across blocks.
      current.set[name] = name in current.set ? `${current.set[name]}, ${value}` : value;
    }
  }
  return { blocks, longest };
}

// ---- policies ---------------------------------------------------------------

/** A CSP's directives, by name. */
export function parsePolicy(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
  }
  return directives;
}

const FALLBACK: Record<string, string[]> = {
  "frame-src": ["frame-src", "child-src", "default-src"],
};

/** Whether the policy lets `source` through for `directive`, falling back as browsers do. */
export function allows(policy: string, directive: string, source: string): boolean {
  const directives = parsePolicy(policy);
  const chain = FALLBACK[directive] ?? [directive, "default-src"];
  const list = chain.map((name) => directives.get(name)).find((l) => l !== undefined);
  if (list === undefined) return true;
  if (list.includes(source)) return true;
  // `*` matches network schemes, not `blob:` or `'self'` written as a keyword.
  return list.includes("*") && /^(?:https?|wss?):|^'self'$/.test(source);
}

/**
 * Whether a policy lets a page of `origin` open a WebSocket to `address`, as Chromium, Firefox and
 * WebKit read it: only a source with a WebSocket scheme does, besides `*` and, for the page's own
 * host, `'self'`; `https://run.example.org` and `run.example.org` do not. `ws` lets `wss` through.
 */
export function reaches(policy: string, address: URL, origin?: string): boolean {
  const directives = parsePolicy(policy);
  const list = directives.get("connect-src") ?? directives.get("default-src");
  if (list === undefined) return true;
  const { protocol, hostname, port, host, pathname } = address;
  return list.some((given) => {
    if (given === "*") return true;
    if (given.toLowerCase() === "'self'") {
      const site = origin === undefined ? undefined : new URL(origin);
      return site?.host === host && (protocol === "wss:" || site.protocol === "http:");
    }
    const parts = /^(wss?:)(?:\/\/([^/:[]+|\[[^\]]*\])(?::(\d+|\*))?(\/.*)?)?$/i.exec(given);
    const [scheme, name] = [parts?.[1]?.toLowerCase(), parts?.[2]?.toLowerCase()];
    if (scheme === undefined || (scheme !== protocol && scheme !== "ws:")) return false;
    if (name === undefined) return true; // the scheme alone
    const [itsPort = "", path = "/"] = parts?.slice(3) ?? [];
    return (
      (name.startsWith("*") ? hostname.endsWith(name.slice(1)) : name === hostname) &&
      (itsPort === "*" || itsPort === port || (port === "" && itsPort === DEFAULT_PORTS[scheme])) &&
      (path.endsWith("/") ? pathname.startsWith(path) : pathname === path)
    );
  });
}
const DEFAULT_PORTS: Record<string, string> = { "ws:": "80", "wss:": "443" };

/**
 * What a document's head says of its policy, as a browser reads it (./head.ts). `metas`: the meta
 * policies it enforces. `first`: the one it enforces from its start, by its first element after those
 * that name the encoding; undefined where something else comes first.
 */
function headPolicies(page: ElementNode): { metas: string[]; first: string | undefined } {
  const { policies, first } = headOf(page);
  return {
    metas: policies.flatMap((meta) => policyOf(meta) ?? []),
    first: first && policyOf(first),
  };
}

/** A document's tree, or why it is not read (./html.ts). */
function treeOrWhy(html: string): ElementNode | string {
  try {
    return parse(html);
  } catch (error) {
    if (error instanceof Unreadable) return error.message;
    throw error;
  }
}

/** The policy that a document enforces from its start; one that is not read has none. */
function firstPolicy(html: string): string | undefined {
  const page = treeOrWhy(html);
  return typeof page === "string" ? undefined : headPolicies(page).first;
}

/** Each policy of a header's value: a comma separates two policies (CSP 3, §4.1). */
const splitPolicies = (value: string): string[] =>
  value
    .split(",")
    .map((policy) => policy.trim())
    .filter((policy) => policy !== "");

/** A header's value, whatever the case of its name. */
const headerOf = (headers: Sent, header: string): string | undefined =>
  Object.entries(headers).find(([name]) => name.toLowerCase() === header.toLowerCase())?.[1];

/** A header's one word, without its parameters: a value sent twice (`a, a`) is none (RFC 9651). */
const wordOf = (value: string | undefined): string | undefined =>
  /^\s*([a-z-]+)\s*(?:;[^,]*)?$/.exec(value ?? "")?.[1];

/** The headers that isolate a document, with the value that says what a browser does without each. */
const DEFAULTS: Record<string, string> = {
  [COEP]: "unsafe-none",
  "Document-Isolation-Policy": "none",
};
const ISOLATING = Object.keys(DEFAULTS);

/** A header's value, or `undefined` where it is the browser's default, which changes nothing. */
function setting(headers: Sent, header: string): string | undefined {
  const value = headerOf(headers, header);
  const none = DEFAULTS[header];
  const says = none === undefined || !value?.split(",").every((one) => wordOf(one) === none);
  return says ? value : undefined;
}

/** What a page's HTML says of its policy and of the code that runs on it, or why it does not say. */
type ReadPage = Pick<ServedPage, "metas" | "first" | "stray" | "runs" | "languages" | "problem">;

/** What is read of a page that no answer gave. */
const NOT_READ: ReadPage = {
  metas: [],
  first: undefined,
  stray: false,
  runs: false,
  languages: [],
};

/** A page with no such tag holds no playground, and is not parsed: a site may have thousands. */
const MAY_HOLD = /<(?:paidia-|pre)/i;

/** Whether the page's text writes a start tag of this name, wherever. */
const writes = (html: string, tag: string) =>
  new RegExp(`<${tag}[\\t\\n\\f\\r />]`, "i").test(html);

/**
 * What the checks read of a page, or undefined where it holds no playground. One is:
 *
 * - a `<paidia-playground>` or a `<paidia-output>` that the page's text writes, wherever. Most are
 *   elements of the page. One in a `<template>` is too, once a script of the page takes it out: an
 *   island of Astro keeps there what it has not shown yet. So is one that a script writes, and one
 *   that a browser of today keeps where the parser's standard drops it, in a `<select>`. One in a
 *   comment is taken for one: the page is held to a policy that it may not need;
 * - a code block that `upgrade()` makes a playground (`pre > code` with a `language-` class) on a page
 *   with a module script, in a `<template>` too.
 *
 * One that a script makes of other text is not seen: a page that the caller `named` is read as one whose
 * code runs, whatever its HTML shows. A page that cannot be judged is taken for one with a playground, and
 * `problem` says why.
 */
function readPage(html: string, named = false): ReadPage | undefined {
  if (!named && !MAY_HOLD.test(html)) return undefined;
  const page = treeOrWhy(html);
  if (typeof page === "string") return { ...NOT_READ, problem: page };
  const [elements, blocks] = [new Set<string>(), new Set<string>()];
  let [module, written] = [false, 0];
  for (const element of elementsIn(page)) {
    const { tag, attributes } = element;
    if (policyOf(element) !== undefined) written++;
    else if (tag === "paidia-playground") elements.add(attributes.get("language")?.text ?? "");
    else if (tag === "script")
      module ||= attributes.get("type")?.text.trim().toLowerCase() === "module";
    else if (tag === "pre") {
      for (const child of element.children) {
        if (!isElement(child) || child.tag !== "code") continue;
        const names = child.attributes.get("class")?.text ?? "";
        const language = /\blanguage-(\S*)/.exec(names)?.[1];
        if (language !== undefined) blocks.add(language);
      }
    }
  }
  const languages = [...elements, ...(module ? blocks : [])];
  const runs = named || writes(html, "paidia-playground") || languages.length > 0;
  if (!runs && !writes(html, "paidia-output")) return undefined;
  const head = headPolicies(page);
  const read = { ...head, stray: written > head.metas.length, runs, languages };
  // Browsers skip it where the standard, and so the parser, reads text, which ends a head.
  return html.includes("\0")
    ? {
        ...read,
        problem:
          "holds a NUL character, which browsers and the HTML standard read in two ways: take it out",
      }
    : read;
}

/** Whether a page holds a playground: one that runs code, or a `<paidia-output>`. */
export const holdsPlayground = (html: string): boolean => readPage(html) !== undefined;

/** The scripts of a document; of one that is not read, none. */
function scriptsOf(html: string): ElementNode[] {
  const page = treeOrWhy(html);
  return typeof page === "string"
    ? []
    : [...elementsIn(page)].filter(({ tag }) => tag === "script");
}

/** A document without its scripts: a host may add one with a number of its own to each answer. */
function withoutScripts(html: string): string {
  let text = "";
  let at = 0;
  for (const { outer } of scriptsOf(html).sort((a, b) => a.outer.from - b.outer.from)) {
    text += html.slice(at, outer.from);
    at = Math.max(at, outer.to);
  }
  return text + html.slice(at);
}

/** The one script that makes `html` another document than `own`; undefined if more differs. */
const addedScript = (html: string, own: string): ElementNode | undefined =>
  scriptsOf(html).find(
    ({ outer: { from, to } }) =>
      html.length - (to - from) === own.length && html.slice(0, from) + html.slice(to) === own,
  );

/**
 * The policies that a page meets, each enforced: its headers' and its meta elements'. Each rule's value
 * and each comma-separated policy in it is a policy of its own.
 */
const policiesOf = ({ headers, metas }: ServedPage): string[] => [
  ...splitPolicies(headerOf(headers ?? {}, "Content-Security-Policy") ?? ""),
  ...metas,
];

// ---- the checks ---------------------------------------------------------------

/** Manifests valid; the index agrees with them; ids and aliases unique. */
const packagesCheck: Check = ({ index, manifests }) => {
  const findings: Finding[] = [];
  const owner = new Map<string, string>();
  for (const entry of index.packages) {
    const found = manifests.find((m) => m.path === entry.path);
    if (!found || found.manifest.id !== entry.id)
      findings.push(fail(`package ${entry.id}`, `no valid manifest with this id at ${entry.path}`));
    else {
      const differ = aliasesDiffer(entry, found.manifest);
      if (differ) findings.push(fail(`package ${entry.id}`, differ));
    }
    for (const name of new Set([entry.id, ...entry.aliases])) {
      const other = owner.get(name);
      if (other !== undefined)
        findings.push(fail(`name ${name}`, `names two packages: ${other} and ${entry.id}`));
      owner.set(name, entry.id);
    }
  }
  if (findings.length === 0)
    findings.push(
      ok("packages", `${count(index.packages.length, "package")}, ids and aliases unique`),
    );
  return findings;
};

/** A file that `by` names with its SHA-256, by its path in the directory; `is` says what it is. */
interface Pin {
  path: string;
  hash: string;
  by: string;
  is?: string;
}

/** Every file that the index or a package's manifest names with a hash. */
function pinsOf({ index, manifests }: Files): Pin[] {
  const by = "index.json";
  return [
    ...index.packages.flatMap(({ path, hash, l10n }) => [
      ...(hash === undefined ? [] : [{ path: posix.join(path, "manifest.json"), hash, by }]),
      ...Object.values(l10n ?? {}).map((titles) => ({ ...titles, by })),
    ]),
    ...Object.values(index.messages ?? {}).map((catalogue) => ({ ...catalogue, by })),
    ...manifests.flatMap(({ path, manifest }) => [
      ...pieces(manifest).map((piece) => ({
        path: `${index.blobs}${blobName(piece.hash, piece.file)}`,
        hash: piece.hash,
        by: `the manifest of ${manifest.id}`,
        is: `${manifest.id}: ${piece.path}`,
      })),
      ...hashedFiles(manifest).map((file) => ({
        path: posix.join(path, file.path),
        hash: file.hash,
        by: `the manifest of ${manifest.id}`,
      })),
    ]),
  ];
}

/**
 * The directory's files are those of its build, by `files.json`, and each that the index or a manifest
 * names has the hash it is named with. A file that no build wrote is a warning. Where the site itself is the
 * directory, it is looked for in the directories of the build alone: the site has its pages beside them.
 */
const filesCheck: Check = async (loaded) => {
  const since = await changesSince(loaded.dir);
  if (since === undefined)
    return [fail("files", `${FILES}, the build's list of them, is missing or cannot be read`)];
  const { written, missing, changed, added } = since;
  const pins = pinsOf(loaded);
  const named = new Map(pins.map((pin) => [pin.path, pin]));
  const list = (paths: readonly string[]) =>
    some(
      paths.map((path) => {
        const is = named.get(path)?.is;
        return is === undefined ? path : `${path} (${is})`;
      }),
    );
  const findings: Finding[] = [];
  if (missing.length > 0) findings.push(fail("files", `missing: ${list(missing)}`));
  if (changed.length > 0) findings.push(fail("files", `changed since the build: ${list(changed)}`));
  const told = new Set([...missing, ...changed]);
  for (const { path, hash, by } of named.values())
    if (!told.has(path) && written.get(path) !== hash)
      findings.push(
        fail(
          `file ${path}`,
          written.has(path)
            ? `its sha256 is not ${hash}, which ${by} names it with`
            : `${by} names it, and the build did not write it`,
        ),
      );
  if (findings.length === 0)
    findings.push(
      ok("files", `${count(written.size, "file")}, each there and as the build wrote it`),
    );
  const top = (path: string) => /^[^/]+\//.exec(path)?.[0];
  const own = new Set([...written.keys()].map(top));
  const shared = loaded.options.base !== undefined && resolve(loaded.site) === resolve(loaded.dir);
  const strange = added.filter((path) =>
    shared ? own.has(top(path)) && top(path) : !besidePackage(path.split("/", 1)[0] ?? ""),
  );
  if (strange.length > 0)
    findings.push({
      check: "files of no build",
      ok: true,
      warning: true,
      message: `${some(strange)}: this build did not write them, and no playground asks for them. Remove them, or keep them elsewhere`,
    });
  return findings;
};

/** The largest site that GitHub Pages publishes, the best-known host that sends no headers: 1 GB. */
const PAGES_BYTES = 1e9;

/** No file in the site is over the host's size limit, nor the site as a whole. */
const sizesCheck: Check = async ({ site, host }) => {
  const findings: Finding[] = [];
  let all = 0;
  for (const file of await filesIn(site)) {
    const { size } = await stat(join(site, file));
    all += size;
    if (size > MAX_FILE_BYTES)
      findings.push(
        fail(
          `size of ${file}`,
          `${size} bytes: over 25 MiB, which Cloudflare Workers static assets refuse`,
        ),
      );
  }
  if (findings.length === 0) findings.push(ok("sizes", "no file is over 25 MiB"));
  if (host === "none" && all > PAGES_BYTES)
    findings.push({
      check: "size of the site",
      ok: true,
      warning: true,
      message: `${Math.round(all / 1e6)} MB in all, and GitHub Pages publishes 1 GB at the most: build the directory with \`paidia site --compact\`, which stores the languages' files compressed, or with fewer languages`,
    });
  return findings;
};

/**
 * Every frame document `index.json` lists: the default ones by policy, the ones made for variants
 * that need threads (D160), the one for renderers that compile WebAssembly (D273) and the ones made for the
 * recorded network list, whose policy is its directory under `frame/`: `threads/wasm`, `renderers/wasm`, `network/wasm`.
 */
function listedFrames(
  index: DirectoryIndex,
): { policy: string; path: string; network: boolean; isolated?: true }[] {
  return [
    ...Object.entries(index.frames).map(([policy, path]) => ({ policy, path, network: false })),
    ...Object.entries(index.isolatedFrames ?? {}).map(([kind, path]) => ({
      policy: `threads/${kind}`,
      path,
      network: false,
      isolated: true as const,
    })),
    ...Object.entries(index.rendererFrames ?? {}).map(([kind, path]) => ({
      policy: `renderers/${kind}`,
      path,
      network: false,
    })),
    ...Object.entries(index.sandbox?.frames ?? {}).map(([kind, path]) => ({
      policy: `network/${kind}`,
      path,
      network: true,
    })),
  ];
}

/** Why no frame of the directory is isolated as the host serves it; `undefined` where one is. */
function noIsolation({ index, host, options }: LoadedSite): string | undefined {
  if (host === "none") return "this host sends no headers";
  if (index.sandbox?.threads === "off") return "the directory was built with threads off";
  if (index.sandbox?.network !== undefined)
    return "the directory was built with a network list, beside which no isolated frame is made";
  if (index.isolatedFrames === undefined) return "the directory has no frame that carries it";
  return options.threads === "off" ? "the header file leaves it out (--threads off)" : undefined;
}

/** Whether a remote may run every worker a run starts: the files do not say if the site has one. */
function remoteMayRun({ workers }: Manifest): boolean {
  const outputs = workers.filter((w) => w.serves.includes("outputs"));
  return (outputs.length > 0 ? outputs : workers).every((w) => w.remote !== undefined);
}

/**
 * Each package has a variant that can run where the site is served (D160): one whose every variant
 * needs `threads` runs only in an isolated frame. Where the workers that serve its outputs also
 * declare a remote it is a warning: a site's remote may take them, which the files do not say.
 */
const variantsCheck: Check = (loaded) => {
  const why = noIsolation(loaded);
  if (why === undefined) return [];
  return loaded.manifests.flatMap(({ manifest }) => {
    if (!needsThreads(manifest)) return [];
    const check = `variants of ${manifest.id}`;
    const message = `every one needs threads, whose frame needs the header Document-Isolation-Policy, and ${why}`;
    return remoteMayRun(manifest)
      ? [{ check, ok: true, warning: true, message: `${message}: its code runs only on a remote` }]
      : [fail(check, `${message}: ${manifest.name} cannot run`)];
  });
};

/** Whether some variant of each worker runs in the browser, as the host serves the frames. */
const runsInBrowser = (manifest: Manifest, isolation: boolean): boolean =>
  manifest.workers.every((worker) => worker.variants.length > 0) &&
  (isolation || !needsThreads(manifest));

/** What of a package that does not run in the browser has no variant there, for a message. */
function onlyThere({ workers, name }: Manifest): string {
  const ids = workers.filter((worker) => worker.variants.length === 0).map(({ id }) => id);
  return ids.length > 0 && ids.length < workers.length ? `its worker ${ids.join(", ")}` : name;
}

/**
 * The site's remote (`remote`) serves the site: it holds this build of each package that only a remote
 * runs, and each page whose code may go there can connect to it. One that has a browser variant too is a
 * warning, where the package declares a remote or the remote holds another build of it.
 */
const remoteCheck: Check = async (loaded) => {
  const { host, manifests, options, pages } = loaded;
  const address = options.remote === undefined ? undefined : remoteAddress(options.remote);
  if (address === undefined) return [];
  const site = options.online ?? options.origin;
  const check = `remote ${address.host}`;
  const findings: Finding[] = [];
  const warn = (message: string) => findings.push({ check, ok: true, warning: true, message });

  const isolation = noIsolation(loaded) === undefined;
  const info = await askRemote(address).catch((error) => {
    findings.push(fail(check, messageOf(error)));
  });
  const held = new Set(info?.engines.map(({ id, build }) => `${id}.${build}`));
  const served = manifests.filter(({ manifest, build }) => held.has(`${manifest.id}.${build}`));
  for (const { manifest, build } of info ? manifests : []) {
    if (held.has(`${manifest.id}.${build}`)) continue;
    const others = info?.engines.filter(({ id }) => id === manifest.id).length ?? 0;
    const lacks = `it does not hold the site's build of ${manifest.id} (${build.slice(0, 12)}…)${others > 0 ? `, only ${others} other` : ""}`;
    if (!runsInBrowser(manifest, isolation))
      findings.push(fail(check, `${lacks}, and only a remote runs ${onlyThere(manifest)}`));
    else if (others > 0 || manifest.workers.some((w) => w.remote !== undefined))
      warn(`${lacks}: it runs in the browser alone`);
  }
  if (info?.maintenance) warn("it is in maintenance and takes no new session");

  /** Whether a page's code may go to the remote; of one that names no language here, it may. */
  const mayGo = ({ runs, languages }: ServedPage) => {
    const named = manifests.filter(({ manifest: { id, aliases = [] } }) =>
      [id, ...aliases].some((name) => languages.includes(name)),
    );
    const there = (m: Manifest) =>
      !runsInBrowser(m, isolation) || m.workers.some((w) => w.remote !== undefined);
    return (
      runs &&
      (named.length === 0 ||
        named.some((found) => there(found.manifest) || !info || served.includes(found)))
    );
  };
  const asked = pages.filter((page) => page.problem === undefined && mayGo(page));
  for (const page of asked) {
    const policies = policiesOf(page);
    if (!policies.every((policy) => reaches(policy, address, site)))
      findings.push(
        fail(
          `page ${placeOf(page)}`,
          `its policy does not let it reach the remote: add ${address.origin} to connect-src${site === undefined ? " (or, for a remote behind the site's own origin, give that with --origin)" : ""}`,
        ),
      );
    else if (page.headers === undefined)
      findings.push({
        check: `page ${placeOf(page)}`,
        ok: true,
        warning: true,
        message: `${host} sends its headers from its own configuration, which verify reads only from the live site (--online): a policy there needs ${address.origin} in connect-src`,
      });
  }
  if (findings.every((finding) => finding.warning))
    findings.push(
      ok(
        check,
        `holds the site's build of ${served.map(({ manifest }) => manifest.id).join(", ") || "no package"}; ${asked.length} pages may connect to it`,
      ),
    );
  return findings;
};

/** The recorded sandbox is sound, as each switch says of its part; its values, for the page to configure. */
const sandboxRecordCheck: Check = ({ index }) => {
  const recorded = index.sandbox;
  if (recorded === undefined) return [];
  const findings = findingsOf(recorded);
  return findings.length > 0 ? findings : [ok("sandbox record", summaryOf(recorded))];
};

/** The frame documents exist, in the directory of their own policy. */
const framesCheck: Check = async ({ dir, index }) => {
  const findings: Finding[] = [];
  for (const { policy, path } of listedFrames(index)) {
    if (!path.startsWith(`frame/${policy}/`))
      findings.push(fail(`frame ${policy}`, `${path} is not under frame/${policy}/`));
    else if (!(await stat(join(dir, path)).catch(() => undefined))?.isFile())
      findings.push(fail(`frame ${policy}`, `${path} is missing`));
  }
  if (findings.length === 0)
    findings.push(
      ok(
        "frames",
        `${[
          "four frame documents",
          ...(index.isolatedFrames ? ["three for variants that need threads"] : []),
          ...(index.rendererFrames ? ["one for renderers that compile WebAssembly"] : []),
          ...(index.sandbox?.frames ? ["three for the network list"] : []),
        ].join(" and ")}, one directory each`,
      ),
    );
  return findings;
};

/** Directives a policy in a `<meta>` element ignores (CSP 3, "Delivery of policy in a meta element"). */
const META_IGNORED = ["frame-ancestors", "report-uri", "report-to", "sandbox"];

/** Each frame document: its own meta policy first, with no network source. */
const frameDocumentsCheck: Check = async ({ dir, index }) => {
  const findings: Finding[] = [];
  const network = index.sandbox?.network ?? [];
  for (const { policy, path, network: listed } of listedFrames(index)) {
    const html = await readFile(join(dir, path), "utf8").catch(() => undefined);
    if (html === undefined) continue; // framesCheck says so
    const name = `frame ${policy} meta policy`;
    const csp = firstPolicy(html);
    if (csp === undefined) {
      findings.push(fail(name, `${path} has no Content-Security-Policy meta as its first element`));
      continue;
    }
    const directives = parsePolicy(csp);
    if (directives.get("default-src")?.join(" ") !== "'none'")
      findings.push(fail(name, "its policy lacks default-src 'none'"));
    if (listed) {
      // The frames for the list: connect-src is the list and nothing else.
      const problem = connectProblem(directives.get("connect-src"), network, "meta policy");
      if (problem) findings.push(fail(name, problem));
    }
    for (const directive of ["connect-src", "frame-src", "child-src", "img-src", "font-src"]) {
      if (listed && directive === "connect-src") continue;
      const sources = directives.get(directive) ?? [];
      if (sources.some((s) => s === "*" || /^(https?|wss?):/.test(s) || s === "'self'"))
        findings.push(fail(name, `${directive} allows ${sources.join(" ")}`));
    }
  }
  if (findings.length === 0)
    findings.push(
      ok(
        "frame meta policies",
        network.length > 0
          ? "each frame document has its own, first; only the network frames reach the list"
          : "each frame document has its own, first, no network",
      ),
    );
  return findings;
};

/** The one inline script of a frame document, as `packages/frame/build.ts` writes it. */
const SCRIPT_BLOCK = /<script>([\s\S]*?)<\/script>/g;
/** The elements a frame document holds (`documentFor` in `packages/frame/build.ts`). */
const FRAME_TAGS = new Set(["html", "head", "meta", "title", "body", "script"]);
/** The renderer document's one element more: its nested frame, as `NESTED_FRAME` writes it. */
const NESTED = /<iframe sandbox="allow-scripts" title="[^"<>&]*"><\/iframe>/g;

/**
 * Each frame document is the framework's (D68): named by its content and the headers it needs (the
 * first 12 hex digits of the sha256 of both, `FRAME_HEADERS`), one inline script that its policy pins by hash, the exact policy of its
 * kind (with the recorded list for a network frame), and no other element. The worker
 * frames share one script. An index that names any other document fails: a page opens
 * the frames of its elements' directory, and they must be these.
 */
const frameReleaseCheck: Check = async ({ dir, index }) => {
  const findings: Finding[] = [];
  const network = index.sandbox?.network ?? [];
  const scripts = new Map<string, string>();
  for (const { policy, path, network: listed } of listedFrames(index)) {
    const bytes = await readFile(join(dir, path)).catch(() => undefined);
    if (bytes === undefined) continue; // framesCheck says so
    const draws = drawsOutput(policy);
    const kind = policy
      .replace(/^(?:network|threads)\//, "")
      .replace("renderers/", "render-") as PolicyKind;
    const html = bytes.toString("utf8");
    const problems: string[] = [];
    const both = createHash("sha256").update(bytes).update(FRAME_HEADERS);
    const named = both.digest("hex").slice(0, 12);
    if (basename(path) !== `${named}.html`)
      problems.push(
        `its name is not the hash of its content and this version's headers (${named}.html)`,
      );
    const blocks = [...html.matchAll(SCRIPT_BLOCK)];
    const script = blocks[0]?.[1];
    if (blocks.length !== 1 || (html.match(/<script/gi) ?? []).length !== 1 || script === undefined)
      problems.push("it holds other than one inline script");
    else {
      const group = draws ? "render" : "worker";
      const other = scripts.get(group);
      if (other === undefined) scripts.set(group, script);
      else if (other !== script)
        problems.push(`its script differs from the other ${group} frames'`);
    }
    const csp = firstPolicy(html);
    if (csp === undefined || !policyMatches(kind, csp, listed ? connectSrc(network) : []))
      problems.push(`its policy is not the ${kind} frame's`);
    else if (script !== undefined) {
      const hash = createHash("sha256").update(script).digest("base64");
      if (!csp.includes(`'sha256-${hash}'`)) problems.push("its policy does not pin its script");
    }
    const tags = [
      ...html
        .replace(SCRIPT_BLOCK, "<script></script>")
        .replace(/<!--[\s\S]*?-->/g, "")
        .matchAll(/<([a-zA-Z][^\s>/]*)/g),
    ].map((m) => (m[1] ?? "").toLowerCase());
    if (
      draws &&
      ((html.match(NESTED) ?? []).length !== 1 || tags.filter((t) => t === "iframe").length !== 1)
    )
      problems.push('it holds other than one <iframe sandbox="allow-scripts">');
    const extra = [
      ...new Set(tags.filter((t) => !FRAME_TAGS.has(t) && !(draws && t === "iframe"))),
    ];
    if (extra.length > 0) problems.push(`it holds <${extra.join(">, <")}>`);
    if (problems.length > 0)
      findings.push(
        fail(
          `frame ${policy} document`,
          `${path} is not the framework's frame document: ${problems.join("; ")}`,
        ),
      );
  }
  if (findings.length === 0)
    findings.push(
      ok("frame documents", "each is the framework's: its kind's policy pins its one script"),
    );
  return findings;
};

/** The pages that are right, as a check's `ok` says them: of how many, where the site has more. */
const judged = (right: number, pages: readonly ServedPage[], others: number): string => {
  const all = new Set(pages.map(({ path }) => path)).size + others;
  const unseen = `(${others} ${others === 1 ? "shows no playground in its" : "show no playground in their"} HTML)`;
  return right === all
    ? count(right, "page")
    : `${right} of ${all} pages${others === 0 ? "" : ` ${unseen}`}`;
};

/** What is said of the pages' policies where no page was judged. */
const noneJudged = (others: number): Finding =>
  others === 0
    ? ok("pages", "the site has no HTML page beside the playgrounds directory's own")
    : {
        check: "pages",
        ok: true,
        warning: true,
        message: `${others === 1 ? "the site's one page shows no" : `none of the site's ${others} pages shows a`} playground in its HTML, so no page's policy was checked: where a script draws them, name such a page by its file's path, with the option \`page\` (\`--page <path>\` of paidia verify)`,
      };

/**
 * Pages, for a host that sends no headers: each page that holds a playground
 * has a meta policy first in its head, and one that a browser honours.
 */
const metaPagesCheck: Check = ({ host, pages, others }) => {
  if (host !== "none") return [];
  if (pages.length === 0) return []; // pagesCheck says so
  const findings: Finding[] = [];
  let read = 0;
  for (const { path, first: csp, problem } of pages) {
    if (problem !== undefined) continue; // pagesCheck says so
    read++;
    if (csp === undefined) {
      findings.push(
        fail(
          `page ${path}`,
          'its first head element is not <meta http-equiv="Content-Security-Policy">: a host with no headers needs the policy there',
        ),
      );
      continue;
    }
    const ignored = META_IGNORED.filter((name) => parsePolicy(csp).has(name));
    if (ignored.length > 0)
      findings.push(
        fail(
          `page ${path}`,
          `its meta policy has ${ignored.join(", ")}, which a meta policy ignores`,
        ),
      );
  }
  if (findings.length === 0 && read > 0)
    findings.push(
      ok(
        "page meta policies",
        `${judged(read, pages, others)} ${read === 1 ? "carries its" : "carry their"} policy first in the head, without directives a meta policy ignores`,
      ),
    );
  return findings;
};

/**
 * `_headers`: there (online, only the answers count), within the host's limits, with no pattern the
 * host does not take, and detaching no header the host reserves.
 */
const headersFileCheck: Check = async ({ site, base, host, options, documents, pages }) => {
  if (host in SERVER_FILES || host === "none" || hasSiteFile(host)) return [];
  const findings: Finding[] = [];
  const text = await readFile(join(site, "_headers"), "utf8").catch(() => undefined);
  if (text === undefined && options.online !== undefined) return [];
  if (text === undefined)
    return [
      fail(
        "_headers",
        `the site has no ${join(site, "_headers")}: add the rules that paidia headers <dir> --base ${base} --host ${host} prints`,
      ),
    ];
  const { blocks, longest } = parseHeadersFile(text);
  const limits = LIMITS[host];
  if (limits && blocks.length > limits.rules)
    findings.push(fail("_headers rules", `${blocks.length} rules, ${host} takes ${limits.rules}`));
  if (limits && longest > limits.line)
    findings.push(
      fail("_headers lines", `a line has ${longest} characters, ${host} takes ${limits.line}`),
    );
  for (const { pattern, line } of blocks)
    for (const [refused, takes] of REFUSED[host] ?? [])
      if (refused.test(pattern))
        findings.push(
          fail("_headers pattern", `line ${line} (${pattern}): ${host} takes ${takes}`),
        );
  for (const block of blocks)
    for (const name of block.detach)
      if (RESERVED.includes(name.toLowerCase()))
        findings.push(
          fail("_headers detach", `line ${block.line} detaches ${name}, which a host reserves`),
        );

  if (!findings.some((f) => !f.ok))
    findings.push(
      ok(`_headers (${host})`, `${count(blocks.length, "rule")}, within ${host}'s limits`),
    );
  const differ = [...documents, ...pages].filter(({ product }) => product !== undefined);
  const paths = [...new Set(differ.map(({ path }) => path))];
  if (paths.length > 0)
    findings.push({
      check: "_headers order",
      ok: true,
      warning: true,
      message: `Cloudflare Workers runs the rules in the order of their patterns, Cloudflare Pages in the file's, and they send different headers at ${paths.slice(0, 3).join(", ")}${paths.length > 3 ? ` and ${paths.length - 3} more paths` : ""}: put the rules in the order of their patterns, each pattern once (docs/hosts.md)`,
    });
  return findings;
};

const pick = (options: VerifyOptions): Omit<RenderOptions, "base"> => ({
  ...(options.frameAncestors === undefined ? {} : { frameAncestors: options.frameAncestors }),
  ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
  ...(options.embedAncestors === undefined ? {} : { embedAncestors: options.embedAncestors }),
  ...(options.threads === undefined ? {} : { threads: options.threads }),
});

/**
 * The rules the build writes for this directory, from its own documents: each listed frame's rule
 * with the policy its document carries (`frameReleaseCheck` holds that to its kind's) and
 * `sandbox allow-scripts`, as `policies()` writes a header, and the embed page's where the
 * directory holds it. A `headers.json` from elsewhere cannot widen what is expected.
 */
async function builtRules(loaded: LoadedSite): Promise<Rule[]> {
  const { dir, index, base, options } = loaded;
  const frames: FrameHeaders = {};
  for (const { policy, path, isolated } of listedFrames(index)) {
    const html = await readFile(join(dir, path), "utf8").catch(() => undefined);
    const meta = html === undefined ? undefined : firstPolicy(html);
    if (meta !== undefined)
      frames[policy] = {
        header: `${meta}; sandbox allow-scripts`,
        ...(isolated ? { headers: ISOLATION_HEADERS } : {}),
      };
  }
  const embedded = (await stat(join(dir, "embed", "index.html")).catch(() => undefined))?.isFile();
  const built = headersData({
    frames,
    ...(embedded ? { embed: { header: embedPageDocument().policy } } : {}),
  });
  const rules = rulesFor(built, { base, ...pick(options) });
  // `embed` is the same page, where a host sends it there (`documentsOf`).
  const page = rules.find(({ pattern }) => pattern === `${base}embed/*`);
  return page === undefined ? rules : [...rules, { ...page, pattern: `${base}embed` }];
}

/**
 * The headers a frame document or the embed page must be sent with, by name. The last: with the
 * site's, WebKit gives a frame's workers shared memory (D7), and the embed page loads no frame.
 */
const GUARDED: readonly string[] = [
  "Content-Security-Policy",
  "Permissions-Policy",
  "Document-Isolation-Policy",
  COEP,
];
/** The renderer frame's besides: Chromium connects for a navigation that its policy refuses (D232). */
const RENDER_GUARDED: readonly string[] = [...GUARDED, "Connection-Allowlist"];
/** An isolated frame's besides (D160): without it, a page isolated whole does not load it. */
const ISOLATED_GUARDED: readonly string[] = [...GUARDED, "Cross-Origin-Resource-Policy"];

/** The headers a frame document is held to. Where none are sent, it does without the further ones. */
function guardedAt(host: Host, policy: string, isolated = false): readonly string[] {
  if (host === "none") return GUARDED;
  if (isolated) return ISOLATED_GUARDED;
  return drawsOutput(policy) ? RENDER_GUARDED : GUARDED;
}

/** The framed embed's page, as a finding names it. */
const EMBED_PAGE = "embed page";

/**
 * How a header is not the one expected, by the parts that differ: a whole policy says neither what a
 * proxy added at its end nor what it changed. A part is a directive with one of its sources.
 */
function difference(header: string, sent: string | undefined, own: string | undefined): string {
  const parts = (value = "") =>
    withoutSecrets(value)
      .split(/[;,]/)
      .flatMap((part) => {
        const [name = "", ...sources] = part.trim().split(/\s+/);
        return sources.length === 0 ? [name] : sources.map((source) => `${name} ${source}`);
      })
      .filter((part) => part !== "");
  const list = (found: readonly string[]) => {
    const shown = found.slice(0, 4).map((p) => (p.length > 80 ? `${p.slice(0, 80)}…` : p));
    return `${shown.join(", ")}${found.length > 4 ? ` and ${found.length - 4} more` : ""}`;
  };
  const [has, needs] = [parts(sent), parts(own)];
  if (sent === undefined) return `is served with no ${header}: its own is ${list(needs)}`;
  const other =
    header === "Content-Security-Policy" && splitPolicies(sent).length > 1
      ? "is served with more than one policy"
      : `is served with a ${header} other than its own`;
  if (own === undefined) return `${other}: ${list(has)}, where it has none`;
  const adds = has.filter((part) => !needs.includes(part));
  const lacks = needs.filter((part) => !has.includes(part));
  const told = [
    ...(adds.length > 0 ? [`it adds ${list(adds)}`] : []),
    ...(lacks.length > 0 ? [`it lacks ${list(lacks)}`] : []),
  ];
  return `${other}: ${told.join("; ") || "the same parts, in another order or twice"}`;
}

/** A header's parts by name: a policy's directives, or the entries of a list. */
const partsOf = (header: string, value: string): Map<string, string> =>
  header === "Content-Security-Policy"
    ? new Map(
        Array.from(parsePolicy(value), ([name, sources]) => [
          name,
          [name, ...sources.toSorted()].join(" "),
        ]),
      )
    : new Map(value.split(",").map((one) => [one.split("=")[0]?.trim() ?? "", one.trim()]));

/**
 * The parts of a document's own header that count beside the one sent, on a host that sends none by
 * itself: the document carries its policy, so what the header leaves out is not missed. But where it
 * lists sources it must list them all: `script-src` alone stands in for `worker-src` too.
 */
function ownBeside(header: string, sent: string, own: string): string {
  const has = [...partsOf(header, sent).keys()];
  const lists = has.some((name) => name.endsWith("-src"));
  return Array.from(partsOf(header, own))
    .filter(([name]) => has.includes(name) || (lists && name.endsWith("-src")))
    .map(([, part]) => part)
    .toSorted()
    .join("; ");
}

/** Whether a header changes nothing for a document that carries its policy: each policy acts alone. */
const changesNothing = (header: string, sent: string, own: string): boolean =>
  (header === "Content-Security-Policy" ? splitPolicies(sent) : [sent]).every((one) => {
    const parts = partsOf(header, one);
    parts.delete("upgrade-insecure-requests"); // these documents load nothing from an `http:` address
    return [...parts.values()].toSorted().join("; ") === ownBeside(header, one, own);
  });

/**
 * Each frame document and the embed page, as the host serves them, carry the guarded headers the
 * build gives them, and only those. A host that sends no headers may leave them out, not change them.
 */
const frameHeadersCheck: Check = async (loaded) => {
  const { host, options, documents, base } = loaded;
  if (documents.length === 0) return []; // headersFileCheck says so, or the host sends none
  const expected = await builtRules(loaded);
  const findings: Finding[] = [];
  for (const served of documents) {
    const { name: document, path, guarded, headers, problem } = served;
    const name = `${document} at ${placeOf(served)}`;
    if (problem !== undefined) findings.push(fail(name, problem));
    if (headers === undefined) continue;
    const want = headersAt(path, expected);
    const csp = headerOf(headers, "Content-Security-Policy");
    if (csp === undefined && host !== "none")
      findings.push(fail(name, "is served with no Content-Security-Policy"));
    for (const header of guarded) {
      const value = setting(headers, header);
      const own = want[header];
      if ((host === "none" ? value : csp) === undefined || value === own) continue;
      const beside = host === "none" && value !== undefined && own !== undefined;
      if (beside && changesNothing(header, value, own)) continue;
      if (document === EMBED_PAGE && ISOLATING.includes(header)) {
        // Which no browser reads, a page is not isolated by.
        if (wordOf(value) !== undefined)
          findings.push(
            fail(
              name,
              `is sent ${header}: ${value}, with which it loads no frame and runs nothing: take the header off ${base}embed/${hasSiteFile(host) ? "" : ` (in _headers: ! ${header})`}`,
            ),
          );
      } else
        findings.push(
          fail(name, difference(header, value, beside ? ownBeside(header, value, own) : own)),
        );
    }
    const frameOptions = headerOf(headers, "X-Frame-Options");
    if (frameOptions === undefined) continue;
    const keeps = NO_DETACH[host];
    if (options.xFrameOptions === "detach")
      findings.push(
        fail(
          name,
          keeps !== undefined
            ? `is sent X-Frame-Options: ${frameOptions}, which ${keeps} cannot take off: set it by rules that do not match ${base}`
            : `is sent X-Frame-Options: ${frameOptions}, which --x-frame-options detach removes`,
        ),
      );
    else if (csp !== undefined)
      findings.push({
        check: name,
        ok: true,
        message: `also sent X-Frame-Options: ${frameOptions}; browsers ignore it beside frame-ancestors, and --x-frame-options detach removes it`,
      });
    else if (/\bdeny\b/i.test(frameOptions))
      findings.push(
        fail(
          name,
          `is sent X-Frame-Options: ${frameOptions} and no frame-ancestors, which would override it: no page can hold the frame`,
        ),
      );
  }
  const added = new Set(documents.filter((document) => document.added).map(({ name }) => name));
  if (added.size > 0)
    findings.push({
      check: "frame documents",
      ok: true,
      warning: true,
      message: `something in front of the site adds a script, as Cloudflare's JavaScript detections do, to: ${[...added].join(", ")}. The document's policy refuses it and the playground runs, with an error in the console. Turn it off for ${base}, or for the site (docs/hosts.md, "Cloudflare and Netlify")`,
    });
  if (!findings.some((f) => !f.ok))
    findings.push(
      ok(
        `frame headers (${options.online ?? host})`,
        host === "none"
          ? "no frame and no embed page is sent a policy other than its own"
          : "each frame and the embed page has exactly its own policy",
      ),
    );
  return findings;
};

/**
 * The directives of a `Cache-Control` that say the opposite of the build's own. A cache follows the
 * first of two ages, or the stricter of two directives, or neither (RFC 9111, 4.2.1), and a shared
 * cache may follow another than a browser: so one is wrong beside the right one too.
 */
function cachedOtherwise(sent: string, own: string): string[] {
  const read = (value: string) =>
    Array.from(value.matchAll(/([\w-]+)(?:=("[^"]*"|[^\s,]*))?/g), ([text, name = "", given]) => ({
      text,
      name: name.toLowerCase(),
      given: given?.replaceAll('"', ""),
    }));
  // What is no number of seconds is stale at once.
  const seconds = (given: string | undefined) => (/^\d+$/.test(given ?? "") ? Number(given) : 0);
  const kept = seconds(read(own).find(({ name }) => name === "max-age")?.given);
  return read(sent)
    .filter(({ name, given }) => {
      if (name === "max-age" || name === "s-maxage")
        return kept === 0 ? seconds(given) > 0 : seconds(given) < kept;
      if (kept === 0)
        return name === "immutable" || (name === "stale-while-revalidate" && seconds(given) > 0);
      // With fields named, `no-cache` and `private` are about those.
      return name === "no-store" || (["no-cache", "private"].includes(name) && !given);
    })
    .map(({ text }) => text);
}

/**
 * How long a browser and a cache keep the documents, `index.json` and the other files. A host that
 * sends no headers of ours keeps them as it likes, and a file sent with none is the cache's to judge.
 */
const cachingCheck: Check = async (loaded) => {
  const { host, options, cached, documents } = loaded;
  if (host === "none" || cached.length === 0) return [];
  const expected = await builtRules(loaded);
  const findings: Finding[] = [];
  for (const served of [...cached, ...documents]) {
    const name = `caching of ${placeOf(served)}`;
    const { path, headers, problem } = served;
    // What a document's answer is instead, `frameHeadersCheck` says.
    if (problem !== undefined && !("name" in served)) findings.push(fail(name, problem));
    const sent = headers && headerOf(headers, "Cache-Control");
    const own = headersAt(path, expected)["Cache-Control"];
    if (sent === undefined || own === undefined) continue;
    const wrong = cachedOtherwise(sent, own);
    if (wrong.length > 0)
      findings.push(
        fail(
          name,
          `is sent Cache-Control: ${sent}, where the build's is ${own}: take off what adds ${wrong.join(", ")}`,
        ),
      );
  }
  return findings.length > 0
    ? findings
    : [ok(`caching (${options.online ?? host})`, "nothing sent says otherwise than the build")];
};

/**
 * A host whose rules are part of the site's own JSON file: joining the directory's into it changes nothing. Online
 * a file at its usual place is held to that, if there is one.
 */
const siteFileCheck: Check = ({ options, siteFile }) => {
  if (siteFile === undefined) return [];
  const live = options.online !== undefined;
  if (live && siteFile.text === undefined && options.hostFile === undefined) return [];
  return siteFileFindings(siteFile, live);
};

/** A host that sends the pages' headers by itself: the rendered file is the one `headers.json` makes for the base. */
const renderedFileCheck: Check = async ({ dir, base, host, data, options }) => {
  const name = SERVER_FILES[host];
  if (name === undefined) return [];
  // Apache obeys one in any directory, over the rules of ours, whether or not ours is in `dir`.
  const others =
    host === "apache"
      ? (await filesIn(dir)).filter((path) => path !== name && basename(path) === name)
      : [];
  if (others.length > 0)
    return others.map((path) =>
      fail(name, `${join(dir, path)} is not the build's: Apache would obey it there, so delete it`),
    );
  const file = join(dir, name);
  const got = await readFile(file, "utf8").catch(() => undefined);
  if (got === undefined && options.online !== undefined) return []; // the answers say
  if (got === undefined) {
    const folder = dirname(file);
    const made = await stat(folder).catch(() => undefined);
    const make = made === undefined ? `mkdir -p ${folder} && ` : "";
    return [
      fail(
        name,
        `there is no ${file}: write it with ${make}paidia headers ${dir} --base ${base} --host ${host} > ${file}`,
      ),
    ];
  }
  return got === renderFor(host, data, { base, ...pick(options) })
    ? [ok(name, "is what headers.json renders for this base")]
    : [
        fail(
          name,
          `${file} differs from what headers.json renders for ${base} (pass the --frame-ancestors and --x-frame-options it was rendered with)`,
        ),
      ];
};

/** The directives that limit where a page's frames load from, `frame-src` and its fallbacks. */
const FRAME_DIRECTIVES = FALLBACK["frame-src"] ?? [];

/**
 * A source that lets a frame load from a host the site does not name: `*`, a scheme alone
 * (`https:`; `data:` and `blob:` reach no host), or a host that is `*` (`https://*`, `*:443`).
 */
const anyHost = (source: string): boolean =>
  source === "*" ||
  (/^[a-z][a-z0-9+.-]*:$/.test(source) && source !== "data:" && source !== "blob:") ||
  /^(?:[a-z][a-z0-9+.-]*:\/\/)?\*(?::(?:\d+|\*))?(?:\/.*)?$/.test(source);

/**
 * What a policy says of where a frame loads from: `none` for no `frame-src`, `child-src` or
 * `default-src`, the directive and source that allow any host, or `limited`.
 */
function frameLimit(policy: string): "none" | "limited" | { directive: string; source: string } {
  const directives = parsePolicy(policy);
  const directive = FRAME_DIRECTIVES.find((name) => directives.has(name));
  if (directive === undefined) return "none";
  const open = directives.get(directive)?.find((source) => anyHost(source.toLowerCase()));
  return open === undefined ? "limited" : { directive, source: open };
}

/** What a page without a limit on its frames loses (docs/hosts.md). */
const UNLIMITED =
  "nothing on the page limits where a frame loads from, which is the second guard behind each frame's own policy (a frame that navigates itself reaches that host; docs/hosts.md)";

/**
 * The pages that hold a playground allow what `headers.json` lists for pages, and limit where a
 * frame loads from: one of the policies a page meets has `frame-src` (or `child-src`, or
 * `default-src`) without a source that allows any host. A page with no policy at all is a warning:
 * nothing there stops a playground. Where the page's headers are the server's own (`SERVER_FILES`),
 * only its meta policies are read, and a page that none of them limits is a warning too.
 */
const pagesCheck: Check = ({ host, data, pages, others, siteFile }) => {
  if (pages.length === 0) return [noneJudged(others)];
  const findings: Finding[] = [];
  const unread: string[] = [];
  /** The pages with no policy. */
  const bare: string[] = [];
  /** The pages that are as they must be. */
  const read = new Set<string>();
  for (const page of pages) {
    const { headers, problem } = page;
    const path = placeOf(page);
    if (problem !== undefined) {
      findings.push(fail(`page ${path}`, problem));
      continue;
    }
    const policies = policiesOf(page);
    for (const policy of policies)
      for (const [directive, sources] of Object.entries(data.page))
        for (const source of sources)
          if (!allows(policy, directive, source))
            findings.push(
              fail(`page ${path}`, `its policy does not allow ${source} in ${directive}`),
            );
    // The browser enforces every policy, so one that limits frames is enough. A page with no
    // policy on a host that sends no headers already fails for that (`metaPagesCheck`).
    const limits = policies.map(frameLimit);
    if (host === "none" && policies.length === 0) continue;
    if (limits.includes("limited")) read.add(page.path);
    else if (headers === undefined) unread.push(path);
    else if (policies.length === 0)
      bare.push(
        page.stray
          ? `${path} (its <meta> policy stands in the body or in a <template>, where a browser enforces none)`
          : path,
      );
    else {
      const open = limits.find((l) => typeof l === "object");
      findings.push(
        fail(
          `page ${path}`,
          open === undefined
            ? `its policy has no frame-src, child-src or default-src: ${UNLIMITED}; frame-src 'self' limits it`
            : `its ${open.directive} allows any host (${open.source}): ${UNLIMITED}`,
        ),
      );
    }
  }
  if (findings.length === 0 && read.size > 0)
    findings.push(
      ok(
        "pages",
        `${judged(read.size, pages, others)} ${read.size === 1 ? "allows the playgrounds' sources and limits" : "allow the playgrounds' sources and limit"} where a frame loads from`,
      ),
    );
  if (bare.length > 0)
    findings.push({
      check: "pages' policy",
      ok: true,
      warning: true,
      message: `${bare.join(", ")}: no Content-Security-Policy, so ${UNLIMITED}. docs/hosts.md has the policy, and Astro's security.csp writes one`,
    });
  // Of a host whose file cannot be joined, `siteFileCheck` says so.
  if (unread.length > 0 && siteFile === undefined)
    findings.push({
      check: "pages' headers",
      ok: true,
      warning: true,
      message: `${host} sends the pages' headers from its own configuration, which verify reads only from the live site (--online): the policy of ${unread.join(", ")} needs frame-src (or child-src, default-src) without a source that allows any host (docs/hosts.md)`,
    });
  return findings;
};

/** The `Cross-Origin-Embedder-Policy` a browser reads that keeps out frames without the header. */
const embedderOf = (headers: Sent): string | undefined =>
  ["require-corp", "credentialless"].find((word) => word === wordOf(headerOf(headers, COEP)));

/** Whether a page sent these headers is isolated whole. */
const isolates = (headers: Sent): boolean =>
  wordOf(headerOf(headers, COOP)) === "same-origin" && embedderOf(headers) !== undefined;

/**
 * A page with a playground that is sent the headers which isolate it whole (docs/hosts.md,
 * "Threads") gets both: with `Cross-Origin-Embedder-Policy` alone it is not isolated and still loads
 * no frame but the isolated ones. One that the header file isolates is isolated by what the server sends,
 * and the directory has frames that load there. It fails where no code can run; a page of items
 * alone, or one all of whose languages a remote may run, is a warning.
 */
const isolatedPagesCheck: Check = (loaded) => {
  const findings: Finding[] = [];
  const why = noIsolation(loaded);
  const packages = loaded.manifests.map(({ manifest }) => manifest);
  let isolated = 0;
  for (const page of loaded.pages) {
    const { headers, file, runs, languages } = page;
    if (headers === undefined) continue;
    const check = `page ${placeOf(page)}`;
    const warn = (message: string) => findings.push({ check, ok: true, warning: true, message });
    /** A page that loads no frame a variant without threads needs, for the reason `message` gives. */
    const noFrame = (message: string) => {
      const named = packages.filter(({ id, aliases = [] }) =>
        [id, ...aliases].some((name) => languages.includes(name)),
      );
      const stuck = named.filter((manifest) => !remoteMayRun(manifest)).map(({ id }) => id);
      // Where the HTML names none of them, any may be meant.
      const remote = named.length > 0 ? stuck.length === 0 : packages.some(remoteMayRun);
      const of = stuck.length > 0 ? ` of ${stuck.join(", ")}` : "";
      if (!runs) warn(`${message}: an item that needs a frame, HTML, is not drawn there`);
      else if (remote) warn(`${message}: code runs only on a remote`);
      else findings.push(fail(check, `${message}: no playground${of} on it can run`));
    };
    const sent = (header: string) => `${header}: ${headerOf(headers, header) ?? "none"}`;
    if (isolates(headers)) {
      isolated++;
      if (why !== undefined)
        noFrame(`is isolated whole, where only a frame sent ${COEP} loads, and ${why}`);
    } else if (file !== undefined && isolates(file))
      findings.push(
        fail(
          check,
          `is isolated by ${loaded.siteFile?.file ?? "_headers"}, and is sent ${sent(COOP)} and ${sent(COEP)}`,
        ),
      );
    else if (embedderOf(headers) !== undefined)
      noFrame(
        `is sent ${sent(COEP)} and ${sent(COOP)}, which do not isolate it (that takes require-corp and same-origin) and keep out every frame without the first`,
      );
    else if (setting(headers, COEP) !== undefined)
      warn(
        `is sent ${sent(COEP)}, which no browser reads (it takes require-corp, once): it is not isolated`,
      );
  }
  if (isolated > 0 && findings.length === 0)
    findings.push(
      ok("isolated pages", `${count(isolated, "page")} isolated whole, by both headers`),
    );
  return findings;
};

/** The findings that fail, or one that says how many of `what` are well, where there are any. */
const failuresOr = (check: string, what: string, findings: readonly Finding[]): Finding[] => {
  const failed = findings.filter((finding) => !finding.ok);
  return failed.length > 0 || findings.length === 0
    ? failed
    : [ok(check, `${count(findings.length, what)}, each sound`)];
};

/** The file at `path`, as text; undefined where it is not the one of this hash: `filesCheck` says so. */
async function namedText(dir: string, { path, hash }: { path: string; hash: string }) {
  const bytes = await readFile(join(dir, path)).catch(() => undefined);
  const same = bytes !== undefined && createHash("sha256").update(bytes).digest("hex") === hash;
  return same ? bytes.toString("utf8") : undefined;
}

/** Each message catalogue the index lists is sound (D81). */
const messagesCheck: Check = async ({ dir, index }) => {
  const findings: Finding[] = [];
  const catalogues = Object.entries(index.messages ?? {});
  for (const [tag, entry] of catalogues) {
    const check = `messages ${tag}`;
    const text = await namedText(dir, entry);
    if (text === undefined) continue;
    const match = /^export default ([\s\S]*?);?\s*$/.exec(text);
    const problems = checkCatalogue(JSON.parse(match?.[1] ?? "null") as Catalogue);
    findings.push(problems.length > 0 ? fail(check, problems.join("; ")) : ok(check));
  }
  return failuresOr("messages", "translation", findings);
};

/** Each file of titles the index lists (D205) fits its package. */
const titlesCheck: Check = async ({ dir, index, manifests }) => {
  const findings: Finding[] = [];
  for (const { id, path, l10n } of index.packages) {
    const manifest = manifests.find((m) => m.path === path)?.manifest;
    if (!l10n || !manifest) continue;
    for (const [tag, entry] of Object.entries(l10n)) {
      const check = `titles of ${id} ${tag}`;
      const text = await namedText(dir, entry);
      if (text === undefined) continue;
      const titles = validate(l10nFile, JSON.parse(text));
      const problems = titles.ok
        ? strayTitles(manifest, titles.value)
        : [formatIssues(titles.issues)];
      findings.push(problems.length > 0 ? fail(check, problems.join("; ")) : ok(check));
    }
  }
  return failuresOr("titles", "translation", findings);
};

/** The checks that read the playgrounds directory alone, in order. */
const DIRECTORY_CHECKS: readonly Check[] = [
  packagesCheck,
  filesCheck,
  sizesCheck,
  variantsCheck,
  messagesCheck,
  titlesCheck,
  framesCheck,
  frameDocumentsCheck,
  frameReleaseCheck,
  sandboxRecordCheck,
];

/** Every check, of the directory and of the site around it, in the order of the report. */
export const CHECKS: readonly Check[] = [
  ...DIRECTORY_CHECKS,
  headersFileCheck,
  frameHeadersCheck,
  cachingCheck,
  siteFileCheck,
  renderedFileCheck,
  pagesCheck,
  isolatedPagesCheck,
  metaPagesCheck,
  remoteCheck,
];

// ---- what is sent, by the site's files or by the server ----------------------------

/**
 * The rules of the site's header file as its host runs them (./header-readings.ts): `_headers`, or
 * for a host of `SERVER_FILES` what `headers.json` renders (`renderedFileCheck` holds the file to it), which
 * has the directory's paths only, or for one of `SITE_FILES` the site's file with the directory's rules joined
 * (`siteFileCheck` holds it to them), a reading for each site of it. Empty where there is no file.
 */
async function fileRules(files: Files): Promise<readonly FileReading[]> {
  const { site, host, base, data, options, siteFile } = files;
  if (host in SERVER_FILES) return readingsOf(host, rulesFor(data, { base, ...pick(options) }));
  if (host === "none") return [];
  if (hasSiteFile(host))
    return (siteFile?.joined?.sites ?? []).flatMap(({ name, settings }) =>
      readingsOf(host, readRules(host, settings).rules).map((reading) => ({
        ...reading,
        ...(name === undefined ? {} : { product: name }),
      })),
    );
  const text = await readFile(join(site, "_headers"), "utf8").catch(() => undefined);
  return text === undefined ? [] : readingsOf(host, parseHeadersFile(text).blocks);
}

/** Each frame document and the framed embed's page: its file, and its paths, first the one a page opens. */
async function documentsOf({ dir, base, host, index }: Files) {
  const found = listedFrames(index).map(({ policy, path, isolated }) => ({
    name: `frame ${policy}`,
    file: path,
    guarded: guardedAt(host, policy, isolated),
    paths: [`${base}${path}`, `${base}${path}`.replace(/\.html$/, "")],
  }));
  if ((await stat(join(dir, "embed", "index.html")).catch(() => undefined))?.isFile())
    found.push({
      name: EMBED_PAGE,
      file: "embed/index.html",
      guarded: GUARDED,
      // The last by the settings of a site on Vercel or Firebase Hosting; elsewhere it leads to the first.
      paths: [
        ...[`${base}embed/`, `${base}embed/index.html`],
        ...(hasSiteFile(host) ? [`${base}embed`] : []),
      ],
    });
  return found;
}

/**
 * `index.json`, and the first file there is of each other rule of the build's that is no document's. One that no
 * build wrote (`.DS_Store`) says nothing of how the host sends the build's.
 */
async function cachedOf({ dir, base, host }: Files): Promise<{ file: string; path: string }[]> {
  if (host === "none") return [];
  const written = await writtenIn(dir);
  const files = (await filesIn(dir)).filter((file) => written?.has(file));
  const first = (directory: string) => files.find((file) => file.startsWith(directory));
  const define = "element/define.js";
  return [
    "index.json",
    files.includes(define) ? define : first("element/"),
    first("chunks/"),
    first("blobs/"),
    first("packages/"),
  ]
    .filter((file) => file !== undefined)
    .map((file) => ({ file, path: `${base}${encodeURI(file)}` }));
}

/** A page of the site: what is read of its file, its URL path, and what to ask a server for, in order. */
interface Page {
  file: string;
  /** Whether the caller named it. */
  named: boolean;
  page: ReadPage;
  path: string;
  /** Another path at which the host sends it as well. */
  also: string | undefined;
  /**
   * First where the host itself has the file: a host with clean URLs leads `/foo.html` to `/foo`,
   * another may not know `/foo` and answer it with its page for unknown paths.
   */
  urls: readonly string[];
}

/**
 * The paths at which Vercel or Firebase Hosting sends an HTML file, by the site's settings, first the one that others
 * lead to. Without `trailingSlash` a directory's page has the slash, and both send it without one too, Firebase only with
 * `cleanUrls` (its emulator, version 15.39).
 */
function addressesOf(host: Host, path: string, settings: SiteFile["joined"]): string[] {
  const { cleanUrls, trailingSlash } = settings?.sites[0]?.settings ?? {};
  const isIndex = path.endsWith("/index.html");
  if (!isIndex && cleanUrls !== true) return [path];
  const bare = path.replace(isIndex ? /\/index\.html$/ : /\.html$/, "");
  if (bare === "") return ["/"];
  const slash = typeof trailingSlash === "boolean" ? trailingSlash : isIndex;
  const both =
    isIndex && typeof trailingSlash !== "boolean" && (host === "vercel" || cleanUrls === true);
  return both ? [`${bare}/`, bare] : [slash ? `${bare}/` : bare];
}

/**
 * The pages to judge, those that hold a playground and those that `page` names, how many `others`
 * there are, and what is wrong with a name that is no page's. A page of the playgrounds directory's own is none of the site's.
 */
async function pagesOf(
  files: Files,
): Promise<{ judge: Page[]; others: number; missing: Finding[] }> {
  const { site, dir, prefix, host, options, siteFile } = files;
  /** Whether the first address of a file is one that the host itself has. */
  const cleans = host === "cloudflare" || host === "netlify" || hasSiteFile(host);
  /** Where the host serves a file, or for one of `SERVER_FILES` and `none` where one with clean URLs does. */
  const addresses = (path: string): string[] =>
    hasSiteFile(host)
      ? addressesOf(host, path, siteFile?.joined)
      : [path.replace(/\/index\.html$/, "/").replace(/\.html$/, "")];
  // Where the directory is the root of the output, whatever address that has, the pages of the site
  // stand beside the files that the build of the directory wrote.
  const atRoot = resolve(dir) === resolve(site);
  const built = atRoot ? (await changesSince(dir))?.written : undefined;
  const own = new Set((await documentsOf(files)).map(({ file }) => file));
  const all = (await filesIn(site)).filter(
    (file) =>
      file.endsWith(".html") &&
      (atRoot ? !built?.has(file) && !own.has(file) : !join(site, file).startsWith(dir)),
  );
  const named = new Set((options.page ?? []).map((path) => posix.normalize(path)));
  const missing = [...named]
    .filter((path) => !all.includes(path))
    .map((path) =>
      fail(
        `page ${path}`,
        `the site has no such page: name an HTML file by its path in ${site} (play/index.html)`,
      ),
    );
  const judge: Page[] = [];
  for (const file of all) {
    const html = await readFile(join(site, file), "utf8").catch((error) => {
      throw new Error(`${file} cannot be read: ${messageOf(error)}`);
    });
    const page = readPage(html, named.has(file));
    if (page === undefined) continue;
    const url = `${prefix}${encodeURI(file).replace(/[?#]/g, encodeURIComponent)}`;
    const [path = "", also] = addresses(`${prefix}${file}`);
    const [first = ""] = addresses(url);
    const urls = cleans || first.endsWith("/") ? [first, url] : [url, first];
    judge.push({ file, named: named.has(file), page, path, also, urls });
  }
  return { judge, others: all.length - judge.length, missing };
}

/** What is sent, and what was found in reading it. */
type Reading = Pick<LoadedSite, "documents" | "cached" | "pages" | "others"> & {
  findings: Finding[];
};

/** The reading of no file, and what is sent where no file says. */
const NOTHING: readonly FileReading[] = [{ rules: [] }];
const UNKNOWN = [{ headers: undefined }];

/** What the site's own files say is sent. */
async function servedByFiles(files: Files): Promise<Reading> {
  const readings = await fileRules(files);
  const documents = (await documentsOf(files)).flatMap(({ name, guarded, paths }) =>
    paths.flatMap((path) => readAt(path, readings).map((at) => ({ name, guarded, path, ...at }))),
  );
  // With no header file nothing says how a file is sent.
  const cached = (await cachedOf(files)).flatMap(({ path }) =>
    readAt(path, readings).map((at) => ({ path, ...at })),
  );
  const known = !(files.host in SERVER_FILES) && files.siteFile?.problem === undefined;
  const pages: ServedPage[] = [];
  const { judge, others, missing } = await pagesOf(files);
  const sentAt = (path: string) =>
    known ? readAt(path, readings.length > 0 ? readings : NOTHING) : UNKNOWN;
  for (const { page, path, also } of judge) {
    const sent = sentAt(path);
    pages.push(...sent.map((at) => ({ path, ...at, file: at.headers, ...page })));
    const more = also === undefined ? sent : sentAt(also);
    if (also !== undefined && !isDeepStrictEqual(more, sent))
      pages.push(...more.map((at) => ({ path: also, ...at, file: at.headers, ...page })));
  }
  return { documents, cached, pages, others, findings: missing };
}

/** Why a browser shows no document in an answer, by the headers that say what the answer is. */
function notShown(headers: Sent): string | undefined {
  const disposition = headerOf(headers, "Content-Disposition")?.split(";")[0]?.trim();
  if (disposition?.toLowerCase() === "attachment")
    return `is sent as a download (Content-Disposition: ${disposition}): a browser does not show it`;
  // Of a type sent twice the last counts. With none a browser looks at the content, if it may.
  const type = headerOf(headers, "Content-Type")?.split(",").at(-1)?.split(";")[0]?.trim();
  const looks = !/^\s*nosniff/i.test(headerOf(headers, "X-Content-Type-Options") ?? "");
  if (type?.toLowerCase() === "text/html" || (type === undefined && looks)) return undefined;
  return `is sent as ${type ?? "no type"}, not text/html: a browser runs nothing in it`;
}

/** What a server answers at a path: `problem` says why it is of no use, `failed` that none came. */
interface Answered {
  headers: Sent | undefined;
  body?: Buffer;
  cut?: boolean;
  problem?: string;
  failed?: true;
}

/** Asks for a path and reads a size of its body; an answer of status 200, or `also`, is of use. */
type Ask = (url: string, atMost?: number, also?: number) => Promise<Answered>;

/** A path no site has: a host answers it with its page for unknown paths, which may be the home page. */
const NOWHERE = "paidia-verify-no-such-page";
/** How much longer than its file a document's answer is read: what a host adds to it. */
const ADDED_BYTES = 64 * 1024;
/** The files a host may answer an unknown path with, as their paths in the site. */
const FALLBACKS = ["index.html", "404.html", "200.html"];

/**
 * The pages to judge, each as the first of its URLs answers it that gives one. Of those that get what
 * an unknown path gets, only a page whose file that is counts as answered. Scripts are left out of the
 * comparison.
 */
async function pagesFrom(files: Files, listed: readonly Page[], ask: Ask): Promise<ServedPage[]> {
  const { site, host, prefix } = files;
  const readings = host in SERVER_FILES ? [] : await fileRules(files);
  const textOf = (body: Buffer | undefined) => body && withoutScripts(body.toString("utf8"));
  // Asked for as any page is, but a host may send its answer with their status.
  const unknown =
    listed.length > 0
      ? ask(`${prefix}${NOWHERE}`, MAX_FILE_BYTES, 404).then(({ body }) => textOf(body))
      : undefined;

  type Found = { page: ServedPage; file: string; same?: true };
  const unread = (page: Pick<ServedPage, "path" | "file">, problem: string): ServedPage => ({
    ...page,
    headers: undefined,
    ...NOT_READ,
    problem,
  });
  const find = async ({ path, file, named, urls }: Page): Promise<Found> => {
    const [set, other] = readAt(path, readings);
    const page = { path, file: other === undefined ? set?.headers : undefined };
    const elsewhere = await unknown;
    // Its own page for unknown paths a host may send with their status.
    const also = basename(file) === "404.html" ? 404 : 200;
    let same: Found | undefined;
    let first: string | undefined;
    for (const url of urls) {
      const { headers, body, cut, problem, failed } = await ask(url, MAX_FILE_BYTES, also);
      if (failed) return { file, page: unread(page, problem ?? "") };
      const html = cut || body === undefined ? undefined : body.toString("utf8");
      const read = html === undefined ? undefined : readPage(html, named);
      if (html !== undefined && read !== undefined) {
        const found = { file, page: { ...page, headers, ...read } };
        if (elsewhere === undefined || withoutScripts(html) !== elsewhere) return found;
        same ??= { ...found, same: true };
      }
      first ??=
        problem ??
        (cut
          ? `is longer than ${MAX_FILE_BYTES / 2 ** 20} MiB: read no further`
          : "is answered with no playground on it: another version is live");
    }
    return same ?? { file, page: unread(page, first ?? "") };
  };

  const found = await Promise.all(listed.map(find));
  const alike = found.filter(({ same }) => same);
  if (alike.length === 0) return found.map(({ page }) => page);
  const elsewhere = await unknown;
  const own = await Promise.all(
    alike.map(async ({ file }) => textOf(await readFile(join(site, file)))),
  );
  const usual = await Promise.all(
    FALLBACKS.map((file) => readFile(join(site, file)).then(textOf, () => undefined)),
  );
  // The file it is. Where something in front of the site changed it, one that says what a file of a name hosts use says.
  const it = [...own, ...usual].includes(elsewhere)
    ? elsewhere
    : own.find((text) => usual.includes(text));
  const other = new Set(alike.filter((_, i) => own[i] !== it));
  return found.map((one) =>
    other.has(one)
      ? unread(
          one.page,
          "is answered with the page the host gives for unknown paths: it is not live",
        )
      : one.page,
  );
}

/** What the live site at `origin` answers. An error where it does not answer `index.json`. */
async function servedByServer(files: Files, origin: string): Promise<Reading> {
  const { dir, base } = files;
  // Before anything is asked for: a page that cannot be read ends the run.
  const { judge: listed, others, missing } = await pagesOf(files);
  const request = askSite(origin);
  /** What was not read in the time for the whole run, and the error that says so. */
  const late: string[] = [];
  let over: OutOfTime | undefined;
  /** The answer to `url`, its body up to a size; why there is none, or none of use, as its `problem`. */
  const ask: Ask = async (url, atMost = MAX_FILE_BYTES, also = 200) => {
    try {
      const { status, headers, body, cut } = await request(url, atMost);
      return status === 200 || status === also
        ? { headers, body, cut }
        : { headers: undefined, problem: `is answered with status ${status}` };
    } catch (error) {
      if (error instanceof OutOfTime) {
        late.push(url);
        over = error;
      }
      return { headers: undefined, problem: messageOf(error), failed: true };
    }
  };
  /** The answer that must be the directory's `file`; that it has none is another check's finding. */
  const askFile = async (url: string, file: string): Promise<Answered & { added?: boolean }> => {
    const own = await readFile(join(dir, file)).catch(() => undefined);
    const answer = await ask(url, own && own.length + ADDED_BYTES);
    if (answer.body === undefined || own === undefined || (!answer.cut && own.equals(answer.body)))
      return answer;
    if (!answer.cut && file.endsWith(".html")) {
      const [html, text] = [answer.body.toString("latin1"), own.toString("latin1")];
      const script = addedScript(html, text);
      // Refused by the policy of every frame, and by the embed page's when it is inline. With no
      // header the document's own policy says so, for what comes after it.
      const refused = file.startsWith("frame/") || !script?.attributes.has("src");
      const after = files.host !== "none" || firstPolicy(html) === firstPolicy(text);
      if (script !== undefined && refused && after) return { ...answer, added: true };
    }
    const longer = ` (it is over ${ADDED_BYTES / 1024} KiB longer: read no further)`;
    const problem = `is not the directory's ${file}, byte for byte${answer.cut ? longer : ""}: another version is live, or something in front of the site rewrites it`;
    return { ...answer, problem };
  };

  // First alone: a site that does not answer it is not asked for the rest.
  const at = `${base}index.json`;
  const index = await askFile(at, "index.json");
  if (index.body === undefined) throw new Error(`${origin}${at} ${index.problem}`);

  const documents = (await documentsOf(files)).flatMap(({ name, file, guarded, paths }) =>
    paths.map(async (path, i): Promise<ServedDocument[]> => {
      const { headers, problem: other, failed, added = false } = await askFile(path, file);
      const problem = other ?? (headers && notShown(headers));
      // Not every host serves the second path: only an answer that is the document counts there.
      return i > 0 && problem !== undefined && !failed
        ? []
        : [{ name, guarded, path, headers, problem, added: added && problem === undefined }];
    }),
  );

  const findings = [
    ...missing,
    index.problem === undefined
      ? ok(`index.json at ${at}`, "the server answers the directory's, byte for byte")
      : fail(`index.json at ${at}`, index.problem),
  ];
  const { headers } = index;
  // Their headers only: one byte of a body is read.
  const cached = (await cachedOf(files)).map(
    async ({ file, path }): Promise<Served> =>
      file === "index.json" ? { path, headers } : { path, ...(await ask(path, 1)) },
  );
  const [answered, kept, pages] = await Promise.all([
    Promise.all(documents),
    Promise.all(cached),
    pagesFrom(files, listed, ask),
  ]);
  const read = { documents: answered.flat(), cached: kept, pages, others };
  if (over === undefined) return { ...read, findings };
  // Once, in place of a finding for each address.
  const more = late.length > 10 ? ` and ${late.length - 10} more` : "";
  findings.push(
    fail(
      `the site at ${origin}`,
      `${over.message} with ${late.length} addresses not read: ${late.slice(0, 10).join(", ")}${more}`,
    ),
  );
  const inTime = ({ problem }: Served) => problem !== over?.message;
  return {
    documents: read.documents.filter(inTime),
    cached: read.cached.filter(inTime),
    pages: read.pages.filter(inTime),
    others,
    findings,
  };
}

/** A JSON file of the directory; an error that names the file where it is none. */
async function jsonIn(dir: string, path: string): Promise<{ value: unknown; bytes: Buffer }> {
  const bytes = await readFile(join(dir, path));
  try {
    return { value: JSON.parse(bytes.toString("utf8")), bytes };
  } catch (error) {
    throw new Error(`${path} is no JSON: ${messageOf(error)}`);
  }
}

/** Loads the directory and runs every check, or without a `base` those of the directory alone. */
export async function verifySite(siteDir: string, options: VerifyOptions = {}): Promise<Finding[]> {
  const alone = options.base === undefined;
  const [stray] = alone ? Object.entries(options).filter(([, value]) => value !== undefined) : [];
  if (stray !== undefined)
    throw new TypeError(`verifySite: ${stray[0]} is about a site: it needs base`);
  const host = options.host ?? "cloudflare";
  if (!HOSTS.includes(host)) throw new Error(`unknown host ${host}: ${HOSTS.join(", ")}`);
  const { hostFile } = options;
  if (hostFile !== undefined && !hasSiteFile(host))
    throw new TypeError(
      `verifySite: hostFile is for ${Object.keys(SITE_FILES).join(" and ")}, whose file is the site's own`,
    );
  const origin = options.online === undefined ? undefined : siteOrigin(options.online);
  if (options.online !== undefined && origin === undefined)
    throw new TypeError(`verifySite: online is not ${ORIGIN}`);
  if (options.origin !== undefined && siteOrigin(options.origin) === undefined)
    throw new TypeError(`verifySite: origin is not ${ORIGIN}`);
  if (options.remote !== undefined && remoteAddress(options.remote) === undefined)
    throw new TypeError(`verifySite: remote is not ${REMOTE_ADDRESS}`);
  const base = normaliseBase(options.base ?? "/");
  const directory = options.directory === undefined ? base : normaliseBase(options.directory);
  const dir = join(siteDir, directory);
  const prefix = base.endsWith(directory) ? base.slice(0, base.length - directory.length + 1) : "/";
  try {
    const index = validateIndex((await jsonIn(dir, "index.json")).value);
    const data = validateHeadersData((await jsonIn(dir, "headers.json")).value);
    const manifests: LoadedSite["manifests"] = [];
    const problems: Finding[] = [];
    for (const entry of index.packages) {
      const read = await jsonIn(dir, posix.join(entry.path, "manifest.json")).catch(messageOf);
      if (typeof read === "string") {
        problems.push(fail(`manifest ${entry.id}`, read));
        continue;
      }
      const result = validate(manifestSchema, read.value);
      const build = createHash("sha256").update(read.bytes).digest("hex");
      if (result.ok) manifests.push({ path: entry.path, manifest: result.value, build });
      else problems.push(fail(`manifest ${entry.id}`, formatIssues(result.issues)));
    }
    const siteFile =
      hasSiteFile(host) && !alone
        ? await readSiteFile({
            host,
            file: hostFile,
            dir,
            data,
            render: { base, ...pick(options) },
          })
        : undefined;
    const around = { site: siteDir, dir, base, prefix, host, options, siteFile };
    const files: Files = { ...around, index, data, manifests };
    if (alone) {
      const loaded: LoadedSite = { ...files, documents: [], cached: [], pages: [], others: 0 };
      const found = await Promise.all(DIRECTORY_CHECKS.map((check) => check(loaded)));
      return [...problems, ...found.flat()];
    }
    const { documents, cached, pages, others, findings } =
      origin === undefined ? await servedByFiles(files) : await servedByServer(files, origin);
    findings.unshift(...problems);
    const loaded: LoadedSite = { ...files, documents, cached, pages, others };
    for (const check of CHECKS) findings.push(...(await check(loaded)));
    return findings.map(({ message, ...finding }) => ({
      ...finding,
      ...(message === undefined ? {} : { message: withoutSecrets(message) }),
    }));
  } catch (error) {
    if (alone && !(await stat(join(dir, "index.json")).catch(() => undefined)))
      return [
        fail(
          `the directory ${siteDir}`,
          "holds no index.json: it is no playgrounds directory. For a site that holds one, give its base, the URL path of the directory in it",
        ),
      ];
    return [
      fail(
        alone ? `the directory ${siteDir}` : `the directory at ${base}`,
        withoutSecrets(messageOf(error)),
      ),
    ];
  }
}
