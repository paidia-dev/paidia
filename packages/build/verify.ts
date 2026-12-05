/**
 * Checks a site that holds a playgrounds directory, as its host will serve
 * it (docs/plan.md D68): `verifySite(siteDir, { base, host })`, `paidia
 * verify`, `lib.checkSite`. It reads the site's final header file and applies
 * it as the host does, with no server:
 *
 *   - `index.json`, `headers.json` and every manifest are valid; ids and
 *     aliases are unique;
 *   - every worker file is in `blobs/` under its hash, and no file in the
 *     site is over 25 MiB (what Cloudflare Workers static assets take);
 *   - each message catalogue `index.json` lists is there under its hash and sound (D81);
 *   - each frame document exists, and is served with exactly one policy, its
 *     own, with `sandbox` and `frame-ancestors`, at its path with and
 *     without `.html`;
 *   - each frame document is the framework's: named by its content, one inline
 *     script that its policy pins by hash, the exact policy of its kind, and no
 *     other element (the page opens only the elements' own frames, D68);
 *   - nothing detaches a header a host reserves, and the header file is
 *     within the host's rule and line limits;
 *   - the pages that hold a playground allow, in their own policy (a header
 *     or a meta element), the sources `headers.json` lists for pages.
 *
 * `cloudflare` and `netlify` read `_headers`; `nginx` and `caddy` have no
 * header file to apply here, so the file `paidia headers` renders for
 * them (`headers/nginx.conf`, `headers/Caddyfile` in the directory) must be
 * the one `headers.json` renders for the base.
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
 * Each check is a function of the loaded site that returns findings, so a
 * later check (a `connect-src` source that is a server the site operates,
 * D71) is one more entry of `CHECKS`.
 *
 *   node packages/build/verify.ts <site-dir> <base> [cloudflare|netlify|nginx|caddy|none]
 */
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { type Finding, report } from "../conformance/findings.ts";
import {
  type HeadersData,
  type Host,
  HOSTS,
  normaliseBase,
  type RenderOptions,
  type Rule,
  rulesFor,
  toCaddy,
  toNginx,
  validateHeadersData,
} from "../headers/index.ts";
import {
  blobName,
  type Catalogue,
  checkCatalogue,
  type DirectoryIndex,
  formatIssues,
  type Manifest,
  manifestSchema,
  validate,
  validateIndex,
  type Renderers,
  renderersKey,
} from "../protocol/index.ts";
import { type FrameKind, policyMatches, validateNetwork } from "../frame/policy.ts";
import { MAX_FILE_BYTES } from "./assemble.ts";
import { pieces } from "./site.ts";

export interface VerifyOptions extends Pick<RenderOptions, "frameAncestors" | "xFrameOptions"> {
  /** The URL path under which the site serves the playgrounds directory. */
  base: string;
  /**
   * The directory's path in `siteDir`, when it is not `base` (a site served
   * under a prefix, as `/sub/`, keeps the directory at `paidia/`).
   */
  directory?: string;
  /** Default `cloudflare`. `none`: a host that sends no headers. */
  host?: Host;
}

/** What the checks share: the loaded site. */
export interface Loaded {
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
  manifests: { path: string; manifest: Manifest }[];
}

export type Check = (loaded: Loaded) => Promise<Finding[]> | Finding[];

/** Rule and line limits of the hosts that have them (Cloudflare's `_headers`). */
const LIMITS: Partial<Record<Host, { rules: number; line: number }>> = {
  cloudflare: { rules: 100, line: 2000 },
};

/** Headers a host refuses to have detached, or answers with a joined value (docs/plan.md D17). */
const RESERVED = ["x-content-type-options"];

const ok = (check: string, message?: string): Finding => ({
  check,
  ok: true,
  ...(message ? { message } : {}),
});
const fail = (check: string, message: string): Finding => ({ check, ok: false, message });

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

/** A pattern as a host reads it: `*` is a splat, `:name` a placeholder for one segment. */
export function patternMatches(pattern: string, path: string): boolean {
  const source = pattern
    .split(/(\*|:[A-Za-z]\w*)/)
    .map((part) =>
      part === "*"
        ? ".*"
        : part.startsWith(":")
          ? "[^/]+"
          : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${source}$`).test(path);
}

/** The headers a host sends for `path`: every matching block in file order, detaching, then setting. */
export function effectiveHeaders(path: string, blocks: readonly Rule[]): Record<string, string> {
  const result = new Map<string, { name: string; value: string }>();
  for (const block of blocks) {
    if (!patternMatches(block.pattern, path)) continue;
    for (const name of block.detach) result.delete(name.toLowerCase());
    for (const [name, value] of Object.entries(block.set)) {
      const known = result.get(name.toLowerCase());
      result.set(name.toLowerCase(), { name, value: known ? `${known.value}, ${value}` : value });
    }
  }
  return Object.fromEntries([...result.values()].map((h) => [h.name, h.value]));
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
  return list.includes("*") && /^https?:|^'self'$/.test(source);
}

/** The policies a page meets: its headers' and its meta elements'. */
function metaPolicies(html: string): string[] {
  const found: string[] = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/http-equiv\s*=\s*["']?content-security-policy["']?/i.test(tag)) continue;
    const content = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (value !== undefined)
      found.push(
        value
          .replaceAll("&#39;", "'")
          .replaceAll("&#x27;", "'")
          .replaceAll("&quot;", '"')
          .replaceAll("&amp;", "&"),
      );
  }
  return found;
}

// ---- the checks ---------------------------------------------------------------

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)));
}

/** Manifests valid; the index agrees with them; ids and aliases unique. */
const packagesCheck: Check = ({ index, manifests }) => {
  const findings: Finding[] = [];
  const owner = new Map<string, string>();
  for (const entry of index.packages) {
    const found = manifests.find((m) => m.path === entry.path);
    if (!found || found.manifest.id !== entry.id)
      findings.push(fail(`package ${entry.id}`, `no valid manifest with this id at ${entry.path}`));
    for (const name of new Set([entry.id, ...entry.aliases])) {
      const other = owner.get(name);
      if (other !== undefined)
        findings.push(fail(`name ${name}`, `names two packages: ${other} and ${entry.id}`));
      owner.set(name, entry.id);
    }
  }
  if (findings.length === 0)
    findings.push(ok("packages", `${index.packages.length} packages, ids and aliases unique`));
  return findings;
};

/** Every worker file in `blobs/` under its hash; no file in the site over the host's size limit. */
const blobsCheck: Check = async ({ dir, site, index, manifests }) => {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const { manifest } of manifests)
    for (const piece of pieces(manifest)) {
      const name = blobName(piece.hash, piece.file);
      if (seen.has(name)) continue;
      seen.add(name);
      const file = join(dir, index.blobs, name);
      const bytes = await readFile(file).catch(() => undefined);
      if (!bytes) findings.push(fail(`blob ${name}`, `missing (${manifest.id}: ${piece.path})`));
      else if (createHash("sha256").update(bytes).digest("hex") !== piece.hash)
        findings.push(
          fail(`blob ${name}`, `its sha256 is not ${piece.hash} (${manifest.id}: ${piece.path})`),
        );
    }
  for (const file of await walk(site)) {
    const { size } = await stat(join(site, file));
    if (size > MAX_FILE_BYTES)
      findings.push(
        fail(
          `size of ${file}`,
          `${size} bytes: over 25 MiB, which Cloudflare Workers static assets refuse`,
        ),
      );
  }
  if (findings.length === 0)
    findings.push(ok("blobs", `${seen.size} files, each under its hash, none over 25 MiB`));
  return findings;
};

/**
 * Every frame document `index.json` lists: the default ones by policy, and the ones made
 * for the recorded network list, whose policy is its directory under `frame/`: `network/wasm`.
 */
function listedFrames(index: DirectoryIndex): { policy: string; path: string; network: boolean }[] {
  return [
    ...Object.entries(index.frames).map(([policy, path]) => ({ policy, path, network: false })),
    ...Object.entries(index.sandbox?.frames ?? {}).map(([kind, path]) => ({
      policy: `network/${kind}`,
      path,
      network: true,
    })),
  ];
}

/** The recorded sandbox is well formed: a sound list, with a frame per worker policy exactly when there is one. */
const sandboxRecordCheck: Check = ({ index }) => {
  const recorded = index.sandbox;
  if (recorded === undefined) return [];
  const findings: Finding[] = [];
  const network = recorded.network ?? [];
  try {
    const sound = validateNetwork(network, "index.json sandbox.network");
    if (sound.join(" ") !== network.join(" "))
      findings.push(fail("sandbox network", "the list is not sorted, or repeats an origin"));
  } catch (error) {
    findings.push(fail("sandbox network", error instanceof Error ? error.message : String(error)));
  }
  if (network.length > 0 !== (recorded.frames !== undefined))
    findings.push(
      fail(
        "sandbox frames",
        network.length > 0
          ? "a network list is recorded with no frames made for it"
          : "frames for a network list are recorded with no list",
      ),
    );
  if (findings.length === 0)
    findings.push(
      ok(
        "sandbox record",
        `network [${network.join(" ")}], renderers ${renderersKey(recorded.renderers as Renderers | undefined)}`,
      ),
    );
  return findings;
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
        index.sandbox?.frames
          ? "four frame documents and three for the network list, one directory each"
          : "four frame documents, one directory each",
      ),
    );
  return findings;
};

/** Directives a policy in a `<meta>` element ignores (CSP 3, "Delivery of policy in a meta element"). */
const META_IGNORED = ["frame-ancestors", "report-uri", "report-to", "sandbox"];

/** The tags of a document's head, from its start: `<head>` when there is one. */
function headTags(html: string): { name: string; tag: string }[] {
  const text = html.replace(/<!--[\s\S]*?-->/g, "");
  const head = /<head\b[^>]*>/i.exec(text);
  const root = head ?? /<html\b[^>]*>/i.exec(text) ?? /<!doctype[^>]*>/i.exec(text);
  const rest = root ? text.slice(root.index + root[0].length) : text;
  return [...rest.matchAll(/<([a-zA-Z][^\s>/]*)[^>]*>/g)].map((m) => ({
    name: (m[1] ?? "").toLowerCase(),
    tag: m[0],
  }));
}

/**
 * The meta policy a document enforces from its start: the first element of its
 * head, after a `<meta charset>`. Undefined where something else comes first.
 */
function firstMetaPolicy(html: string): string | undefined {
  const tags = headTags(html);
  const first = tags.find((t) => !(t.name === "meta" && /\bcharset\s*=/i.test(t.tag)));
  return first && first.name === "meta" ? metaPolicies(first.tag)[0] : undefined;
}

/** Each frame document: its own meta policy first, with no network source. */
const frameDocumentsCheck: Check = async ({ dir, index }) => {
  const findings: Finding[] = [];
  const network = index.sandbox?.network ?? [];
  for (const { policy, path, network: listed } of listedFrames(index)) {
    const html = await readFile(join(dir, path), "utf8").catch(() => undefined);
    if (html === undefined) continue; // framesCheck says so
    const name = `frame ${policy} meta policy`;
    const csp = firstMetaPolicy(html);
    if (csp === undefined) {
      findings.push(fail(name, `${path} has no Content-Security-Policy meta as its first element`));
      continue;
    }
    const directives = parsePolicy(csp);
    if (directives.get("default-src")?.join(" ") !== "'none'")
      findings.push(fail(name, "its policy lacks default-src 'none'"));
    if (listed) {
      // The frames for the list: connect-src is the list and nothing else.
      const sources = directives.get("connect-src") ?? [];
      if (sources.join(" ") !== network.join(" "))
        findings.push(
          fail(
            name,
            `connect-src is [${sources.join(" ")}], the recorded list is [${network.join(" ")}]`,
          ),
        );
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

/**
 * Each frame document is the framework's (D68): named by its content (the sha256's first
 * 12 hex digits), one inline script that its policy pins by hash, the exact policy of its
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
    const kind = policy.replace(/^network\//, "") as FrameKind;
    const html = bytes.toString("utf8");
    const problems: string[] = [];
    const named = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    if (basename(path) !== `${named}.html`)
      problems.push(`its name is not its content's hash (${named}.html)`);
    const blocks = [...html.matchAll(SCRIPT_BLOCK)];
    const script = blocks[0]?.[1];
    if (blocks.length !== 1 || (html.match(/<script/gi) ?? []).length !== 1 || script === undefined)
      problems.push("it holds other than one inline script");
    else {
      const group = kind === "render" ? "render" : "worker";
      const other = scripts.get(group);
      if (other === undefined) scripts.set(group, script);
      else if (other !== script)
        problems.push(`its script differs from the other ${group} frames'`);
    }
    const csp = firstMetaPolicy(html);
    if (csp === undefined || !policyMatches(kind, csp, listed ? network : []))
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
    const extra = [...new Set(tags.filter((t) => !FRAME_TAGS.has(t)))];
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

/**
 * Pages, for a host that sends no headers: each page that holds a playground
 * has a meta policy first in its head, and one that a browser honours.
 */
const metaPagesCheck: Check = async ({ site, base, prefix, dir, host }) => {
  if (host !== "none") return [];
  const findings: Finding[] = [];
  let pages = 0;
  for (const file of await walk(site)) {
    if (!file.endsWith(".html") || (base !== "/" && join(site, file).startsWith(dir))) continue;
    const html = await readFile(join(site, file), "utf8");
    if (!/<paidia-playground\b/i.test(html)) continue;
    pages++;
    const path = `${prefix}${file}`.replace(/\/index\.html$/, "/").replace(/\.html$/, "");
    const csp = firstMetaPolicy(html);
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
  if (findings.length === 0)
    findings.push(
      ok(
        "page meta policies",
        pages === 0
          ? "no page holds a playground"
          : `${pages} pages carry their policy first in the head, without directives a meta policy ignores`,
      ),
    );
  return findings;
};

/** `_headers`, applied as the host does. */
const headersFileCheck: Check = async ({ site, base, host, index, data, options }) => {
  if (host === "nginx" || host === "caddy" || host === "none") return [];
  const findings: Finding[] = [];
  const text = await readFile(join(site, "_headers"), "utf8").catch(() => undefined);
  if (text === undefined)
    return [
      fail(
        "_headers",
        `the site has no _headers: render it with paidia headers <dir> --base ${base} --for ${host}`,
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
  for (const block of blocks)
    for (const name of block.detach)
      if (RESERVED.includes(name.toLowerCase()))
        findings.push(
          fail("_headers detach", `line ${block.line} detaches ${name}, which a host reserves`),
        );

  const expected = new Map(rulesFor(data, { base, ...pick(options) }).map((r) => [r.pattern, r]));
  for (const { policy, path, network } of listedFrames(index)) {
    const served = `${base}${path}`;
    const rule = expected.get(`${base}frame/${policy}/*`);
    const own = rule?.set["Content-Security-Policy"];
    // The path a host serves for the document, and the one asked for.
    for (const at of [served, served.replace(/\.html$/, "")]) {
      const headers = effectiveHeaders(at, blocks);
      const csp = headers["Content-Security-Policy"];
      const name = `frame ${policy} at ${at}`;
      if (csp === undefined) findings.push(fail(name, "is served with no Content-Security-Policy"));
      else if ((csp.match(/default-src/g) ?? []).length !== 1)
        findings.push(fail(name, `is served with more than one policy: ${csp.slice(0, 80)}…`));
      else if (own !== undefined && csp !== own)
        findings.push(
          fail(name, `is served with a policy other than its own: ${csp.slice(0, 80)}…`),
        );
      else if (!/\bsandbox\b/.test(csp) || !/\bframe-ancestors\b/.test(csp))
        findings.push(fail(name, "its policy lacks sandbox or frame-ancestors"));
      else if (network) {
        const sources = /(?:^|;)\s*connect-src\s+([^;]*)/.exec(csp)?.[1]?.trim();
        const recorded = (index.sandbox?.network ?? []).join(" ");
        if (sources !== recorded)
          findings.push(
            fail(
              name,
              `its header's connect-src is [${sources ?? ""}], the recorded list is [${recorded}]`,
            ),
          );
      }
      const frameOptions = headers["X-Frame-Options"];
      if (frameOptions !== undefined && options.xFrameOptions !== "detach")
        findings.push({
          check: name,
          ok: true,
          message: `also sent X-Frame-Options: ${frameOptions}; browsers ignore it beside frame-ancestors, and --x-frame-options detach removes it`,
        });
    }
  }
  if (!findings.some((f) => !f.ok))
    findings.push(
      ok(`_headers (${host})`, `${blocks.length} rules; each frame has exactly its own policy`),
    );
  return findings;
};

const pick = (options: VerifyOptions): Omit<RenderOptions, "base"> => ({
  ...(options.frameAncestors === undefined ? {} : { frameAncestors: options.frameAncestors }),
  ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
});

/** nginx and Caddy: the rendered file is the one `headers.json` makes for the base. */
const renderedFileCheck: Check = async ({ dir, base, host, data, options }) => {
  if (host !== "nginx" && host !== "caddy") return [];
  const name = host === "nginx" ? "nginx.conf" : "Caddyfile";
  const list = rulesFor(data, { base, ...pick(options) });
  const want = host === "nginx" ? toNginx(list) : toCaddy(list);
  const got = await readFile(join(dir, "headers", name), "utf8").catch(() => undefined);
  if (got === undefined)
    return [
      fail(
        name,
        `no headers/${name}: render it with paidia headers <dir> --base ${base} --for ${host}`,
      ),
    ];
  return got === want
    ? [ok(name, "is what headers.json renders for this base")]
    : [
        fail(
          name,
          `differs from what headers.json renders for ${base} (pass the --frame-ancestors and --x-frame-options it was rendered with)`,
        ),
      ];
};

/** The pages that hold a playground allow what `headers.json` lists for pages. */
const pagesCheck: Check = async ({ site, base, prefix, dir, host, data }) => {
  const findings: Finding[] = [];
  const headerFile =
    host === "cloudflare" || host === "netlify"
      ? parseHeadersFile(await readFile(join(site, "_headers"), "utf8").catch(() => ""))
      : undefined;
  let pages = 0;
  for (const file of await walk(site)) {
    if (!file.endsWith(".html") || (base !== "/" && join(site, file).startsWith(dir))) continue;
    const html = await readFile(join(site, file), "utf8");
    if (!/<paidia-playground\b/i.test(html)) continue;
    pages++;
    const path = `${prefix}${file}`.replace(/\/index\.html$/, "/").replace(/\.html$/, "");
    const policies = [
      ...(headerFile ? [effectiveHeaders(path, headerFile.blocks)["Content-Security-Policy"]] : []),
      ...metaPolicies(html),
    ].filter((p): p is string => p !== undefined);
    for (const policy of policies)
      for (const [directive, sources] of Object.entries(data.page))
        for (const source of sources)
          if (!allows(policy, directive, source))
            findings.push(
              fail(`page ${path}`, `its policy does not allow ${source} in ${directive}`),
            );
  }
  if (findings.length === 0)
    findings.push(
      ok(
        "pages",
        pages === 0
          ? "no page holds a playground"
          : `${pages} pages allow the playgrounds' sources`,
      ),
    );
  return findings;
};

/** Each message catalogue the index lists is there, has its hash, and is sound (D81). */
const messagesCheck: Check = async ({ dir, index }) => {
  const findings: Finding[] = [];
  for (const [tag, entry] of Object.entries(index.messages ?? {})) {
    const check = `messages ${tag}`;
    const text = await readFile(join(dir, entry.path), "utf8").catch(() => undefined);
    if (text === undefined) findings.push(fail(check, `${entry.path} is missing`));
    else if (createHash("sha256").update(text).digest("hex") !== entry.hash)
      findings.push(fail(check, `${entry.path}: its sha256 is not ${entry.hash}`));
    else {
      const match = /^export default ([\s\S]*?);?\s*$/.exec(text);
      const problems = checkCatalogue(JSON.parse(match?.[1] ?? "null") as Catalogue);
      findings.push(problems.length > 0 ? fail(check, problems.join("; ")) : ok(check));
    }
  }
  return findings;
};

/** The checks, in order. */
export const CHECKS: readonly Check[] = [
  packagesCheck,
  blobsCheck,
  messagesCheck,
  framesCheck,
  frameDocumentsCheck,
  frameReleaseCheck,
  sandboxRecordCheck,
  headersFileCheck,
  renderedFileCheck,
  pagesCheck,
  metaPagesCheck,
];

/** Loads the directory and runs every check. */
export async function verifySite(siteDir: string, options: VerifyOptions): Promise<Finding[]> {
  const host = options.host ?? "cloudflare";
  if (!HOSTS.includes(host)) throw new Error(`unknown host ${host}: ${HOSTS.join(", ")}`);
  const base = normaliseBase(options.base);
  const directory = options.directory === undefined ? base : normaliseBase(options.directory);
  const dir = join(siteDir, directory);
  const prefix = base.endsWith(directory) ? base.slice(0, base.length - directory.length + 1) : "/";
  let loaded: Loaded;
  try {
    const index = validateIndex(JSON.parse(await readFile(join(dir, "index.json"), "utf8")));
    const data = validateHeadersData(JSON.parse(await readFile(join(dir, "headers.json"), "utf8")));
    const manifests: Loaded["manifests"] = [];
    const problems: Finding[] = [];
    for (const entry of index.packages) {
      const result = validate(
        manifestSchema,
        JSON.parse(
          await readFile(join(dir, entry.path, "manifest.json"), "utf8").catch(() => "null"),
        ),
      );
      if (result.ok) manifests.push({ path: entry.path, manifest: result.value });
      else problems.push(fail(`manifest ${entry.id}`, formatIssues(result.issues)));
    }
    loaded = { site: siteDir, dir, base, prefix, host, options, index, data, manifests };
    const findings = [...problems];
    for (const check of CHECKS) findings.push(...(await check(loaded)));
    return findings;
  } catch (error) {
    return [
      fail(`the directory at ${base}`, error instanceof Error ? error.message : String(error)),
    ];
  }
}

if (import.meta.main) {
  const [site, base, host = "cloudflare"] = process.argv.slice(2);
  if (!site || !base) {
    console.error("usage: verify.ts <site-dir> <base> [cloudflare|netlify|nginx|caddy|none]");
    process.exit(2);
  }
  const findings = await verifySite(site, { base, host: host as Host });
  console.log(report(findings));
  process.exitCode = findings.every((f) => f.ok) ? 0 : 1;
}
