/**
 * Headers as data (docs/plan.md D17, D68): what each group of paths in a
 * playgrounds directory needs, as `headers.json` in the directory, and
 * rendered for the hosts people use once the site's base is known. One
 * model, several renderers, so every host gets the same policy.
 *
 *   headersData(options)     the rules, relative to the directory (`headers.json`)
 *   validateHeadersData(v)   a `headers.json`, checked
 *   rulesFor(data, options)  the rules under a base, with the frames' `frame-ancestors` and the
 *                            framed embed page's (D101)
 *   patternMatches(p, path)  whether a rule's pattern matches a path, as a host reads it
 *   headersAt(path, rules)   the headers a host sends at a path (`paidia serve`, `paidia verify`)
 *   pageAdditions(options)   what a page with playgrounds adds to its own CSP
 *   pagePolicy(page)         a whole policy for such a page, to copy
 *   cdnAdditions(options)    the same for a page that loads the files from a CDN (D88)
 *   toHeadersFile(rules)     Cloudflare (Pages and Workers static assets) and Netlify `_headers`
 *   toNginx(rules)           `location` blocks
 *   toCaddy(rules)           a `header` block per path
 *   toApache(rules)          an `<If>` block per path
 *   siteRules(host, rules)   the entries of `headers` in `vercel.json` and `firebase.json` (D254)
 *   toJson(rules)            `[{ path, name, value }]`, for a server framework's own settings
 *   renderFor(host, data, o) the file for one host: the page's policy as a comment, Apache's file
 *                            handler (`APACHE_FILES`), then the rules. For Vercel and Firebase JSON,
 *                            which has no comments; `policyNote` is what the others say there
 *   mergeCsp(policy, adds)   a page's CSP with the additions merged in
 *
 * A host that sends no headers (`none`) gets no file: its pages and frames
 * keep their policy in `<meta>` (D75). Such a host cannot restrict who frames
 * the framed embed's page: a meta policy ignores `frame-ancestors`.
 *
 * The frame documents need their own CSP: the page's would block their
 * inline script and WebAssembly. So their rule detaches the site's CSP
 * where the host supports it (`_headers`' `! Content-Security-Policy`).
 * Every rule also detaches Cross-Origin-Resource-Policy before setting it,
 * so that a host that joins rules sends one valid value (see `headersData`),
 * and a frame's and the embed page's rule the headers that isolate a document (`ISOLATING`).
 * The renderer's frame is sent that it opens no connection (`NO_CONNECTION`), and no list of the site's.
 * `X-Frame-Options` is left alone by default (`xFrameOptions: "keep"`):
 * `frame-ancestors` overrides it in every browser, and some hosts refuse to
 * let a site change it (D18). `"detach"` removes it from the frames.
 *
 * A directory per frame policy (`frame/<policy>/<hash>.html`) means one
 * rule ending in `*` covers its documents with and without `.html`, whatever
 * a host's HTML handling does to the path: no twin rules.
 *
 * With `precompressed`, the nginx and Caddy renderers also serve each file's
 * siblings `<file>.gz` and `<file>.br` (packages/build/site.ts) to a browser that
 * accepts them. The other hosts compress by themselves and ignore it.
 *
 * **`headers.json`** holds only what the build writes; everything that reads it refuses anything
 * else, naming the rule and the field (`validateHeadersData`), since a directory may come from
 * elsewhere and each host's file takes its strings as they are:
 *
 *   - a pattern is a path in the directory: letters, digits and `-._~@+` between slashes, no `.` or
 *     `..` segment, `*` only at the end, which every host reads alike; no two match one path;
 *   - a header name is letters, digits and `-`, once in a rule whatever its case; a value is
 *     printable ASCII and tabs;
 *   - a frame's rule is at `frame/<policy>/*` and the embed page's at `embed/*`, each setting a
 *     `Content-Security-Policy` without `frame-ancestors`;
 *   - `page` is what `pageAdditions` writes.
 */
import {
  array,
  boolean,
  formatIssues,
  literal,
  object,
  optional,
  record,
  refine,
  string,
  validate,
} from "../protocol/schema.ts";
import { drawsOutput } from "../sandbox/frame/draws-output.ts";
import { withPageConnect } from "../sandbox/network/policy.ts";

export interface Rule {
  /**
   * A path pattern, as a host reads it (`patternMatches`). The rules `headersData` writes are
   * exact or end in `*`. In `headers.json` relative to the directory, and only such a plain path
   * (`validateHeadersData`).
   */
  pattern: string;
  /** Headers to detach (`_headers`' `!`) before setting. */
  detach: string[];
  set: Record<string, string>;
  /** Serve `<file>.gz` and `<file>.br` where they exist (nginx, Caddy and `serveDirectory`). */
  precompressed?: boolean;
  /**
   * A frame document's rule: its `Content-Security-Policy` lacks `frame-ancestors`,
   * which `rulesFor` adds for the site, and `X-Frame-Options` may be detached.
   */
  frame?: boolean;
  /**
   * The framed embed's page (`embed/`, D101): as `frame`, but `rulesFor` adds the sites that
   * may frame the page (`embedAncestors`).
   */
  embed?: boolean;
}

/** `headers.json`. */
export interface HeadersData {
  headers: 1;
  rules: Rule[];
  /** Sources a page with playgrounds needs in its own policy, by directive. */
  page: Record<string, string[]>;
}

export interface DataOptions {
  /**
   * The frame documents' policies without `frame-ancestors`, by policy name; `headers`: what a
   * switch's own documents carry besides, in place of the rule's value of that name (the threads
   * switch, D160).
   */
  frames: Record<string, { header: string; headers?: Readonly<Record<string, string>> }>;
  /** The directory has compressed siblings (`site.ts --precompress`). */
  precompressed?: boolean;
  /**
   * Further `connect-src` sources a page needs (a server the site operates), as
   * `pageAdditions` takes them.
   */
  connectSrc?: string[];
  /**
   * The framed embed's page, when the directory holds it (`paidia site --embed-page`, D101):
   * its policy without `frame-ancestors` (`embedPageDocument` of `packages/build/site.ts`).
   */
  embed?: { header: string };
}

export interface RenderOptions {
  /**
   * Where the playgrounds are served, with slashes at both ends: `/paidia/`. A segment of other
   * characters than letters, digits and `-._~%@+` is a `TypeError` (`rulesFor`): the base is
   * written into the hosts' files as it is.
   */
  base: string;
  /**
   * Who may frame the frame documents (default `'self'`). With the framed embed's page, its
   * ancestors are added: a browser checks `frame-ancestors` against every ancestor, so the frames
   * in the page must allow the page's own. A `;`, a `,`, a line break or NUL is a `TypeError`: it
   * would end the directive, the policy or the header.
   */
  frameAncestors?: string;
  /**
   * Who may frame the framed embed's page, as `frame-ancestors` sources (default `*`: any site,
   * D101). Checked as `frameAncestors` is.
   */
  embedAncestors?: string;
  /** `detach` also removes `X-Frame-Options` from the frame documents (default `keep`, D18). */
  xFrameOptions?: "keep" | "detach";
  /**
   * `"off"`: no frame document is isolated (D160), whatever the directory was built with: a
   * variant that needs threads does not run, and its package's next one does.
   */
  threads?: "auto" | "off";
}

/**
 * The features a frame document is denied (D105): a `Permissions-Policy` that lists every
 * one a browser documents, since the header has no "all". An opaque origin already lacks the
 * ones whose default allowlist is `'self'`; this closes the ones whose default is `*`
 * (`sync-xhr`, `picture-in-picture`) and the rest by name. A name some browser does not know
 * logs a console warning on every frame load (Chromium's headless build does not know the
 * sensor, Bluetooth, Web Share and advertising ones), so only names every engine we test
 * accepts are listed.
 */
export const DENY_ALL_FEATURES = [
  "accelerometer",
  "autoplay",
  "camera",
  "clipboard-read",
  "clipboard-write",
  "compute-pressure",
  "cross-origin-isolated",
  "display-capture",
  "encrypted-media",
  "fullscreen",
  "gamepad",
  "geolocation",
  "gyroscope",
  "hid",
  "identity-credentials-get",
  "idle-detection",
  "keyboard-map",
  "local-fonts",
  "magnetometer",
  "microphone",
  "midi",
  "otp-credentials",
  "payment",
  "picture-in-picture",
  "private-state-token-issuance",
  "private-state-token-redemption",
  "publickey-credentials-create",
  "publickey-credentials-get",
  "screen-wake-lock",
  "serial",
  "speaker-selection",
  "storage-access",
  "sync-xhr",
  "usb",
  "window-management",
  "xr-spatial-tracking",
];
const PERMISSIONS_POLICY = DENY_ALL_FEATURES.map((feature) => `${feature}=()`).join(", ");

const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "public, max-age=0, must-revalidate";

export function normaliseBase(base: string): string {
  const withLeading = base.startsWith("/") ? base : `/${base}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/**
 * The headers that isolate a document, so that its workers share memory. Every frame's rule takes
 * away the site's (D7, D109 row 25): only the threads frames have them, from their own rule (D160),
 * where the site's `require-corp` joined to it would be no valid policy. So does the framed embed's
 * page, which with either would load none of the frames its code runs in.
 */
const ISOLATING = ["Cross-Origin-Embedder-Policy", "Document-Isolation-Policy"] as const;

/** The value of each that says what a browser does without it (docs/plan.md D218). */
const NEUTRAL = {
  "Cross-Origin-Embedder-Policy": "unsafe-none",
  "Document-Isolation-Policy": "none",
} satisfies Record<(typeof ISOLATING)[number], string>;

/**
 * No connection at all, for the document and each frame inside it (docs/plan.md D232). Its policy refuses
 * a navigation, but Chromium connects to the host before it asks the policy. Chrome and Edge read the
 * header from 152 on; other browsers ignore it, and none reads it from a `<meta>`. Only the renderer's
 * frame has it: programs run in workers, whose policy refuses each request, and the network switch
 * opens origins to them. Its rule detaches the site's own list first: of two values that a host joins,
 * Chromium reads the first.
 */
const NO_CONNECTION = { "Connection-Allowlist": "()" };

/**
 * The rules of a playgrounds directory, relative to it. Options that would write what
 * `validateHeadersData` refuses are a `TypeError`.
 */
export function headersData(options: DataOptions): HeadersData {
  const common = {
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  // A host that joins a site's `/*` rule with these sends a header set in
  // both twice. For CORP that breaks it: Fetch reads `same-origin,
  // same-origin` as no valid policy, so none. So CORP is detached first.
  // X-Content-Type-Options is not: Fetch reads only its first value, so a
  // duplicate `nosniff` is harmless, and some hosts reserve the header and
  // refuse a rule that detaches it.
  const detach = ["Cross-Origin-Resource-Policy"];
  const list: Rule[] = [
    ...Object.entries(options.frames).map(([policy, frame]) => ({
      pattern: `frame/${policy}/*`,
      detach: [
        "Content-Security-Policy",
        ...detach,
        ...ISOLATING,
        ...(drawsOutput(policy) ? Object.keys(NO_CONNECTION) : []),
      ],
      set: {
        ...common,
        "Content-Security-Policy": frame.header,
        "Permissions-Policy": PERMISSIONS_POLICY,
        ...(drawsOutput(policy) ? NO_CONNECTION : {}),
        "Cache-Control": IMMUTABLE,
        ...frame.headers,
      },
      frame: true,
    })),
    // Content-addressed: a blob's name is its hash; a package directory's, its manifest's.
    { pattern: "blobs/*", detach, set: { ...common, "Cache-Control": IMMUTABLE } },
    { pattern: "packages/*", detach, set: { ...common, "Cache-Control": IMMUTABLE } },
    { pattern: "index.json", detach, set: { ...common, "Cache-Control": REVALIDATE } },
    { pattern: "element/*", detach, set: { ...common, "Cache-Control": REVALIDATE } },
    // The elements' files with a hash in their name (packages/element/build.ts, D218).
    { pattern: "chunks/*", detach, set: { ...common, "Cache-Control": IMMUTABLE } },
    // The framed embed's page and its script (D101): a directory, so one rule covers `embed/`,
    // `embed/index.html` and `embed/page.js` whatever a host's HTML handling does to the path.
    ...(options.embed === undefined
      ? []
      : [
          {
            pattern: "embed/*",
            detach: ["Content-Security-Policy", ...detach, ...ISOLATING],
            set: {
              ...common,
              "Content-Security-Policy": options.embed.header,
              "Cache-Control": REVALIDATE,
            },
            embed: true,
          },
        ]),
  ];
  const data: HeadersData = {
    headers: 1,
    rules: options.precompressed ? list.map((rule) => ({ ...rule, precompressed: true })) : list,
    page: pageSources("headersData", options.connectSrc),
  };
  // A frame's or the embed page's policy is written as given: one `headers.json` refuses
  // (`frame-ancestors`, a line break, non-ASCII) is refused here as well.
  const result = validate(dataSchema, data);
  if (!result.ok) throw new TypeError(`headersData: ${formatIssues(result.issues)}`);
  return data;
}

/**
 * A pattern of `headers.json`: a path relative to the directory, as `headersData` writes them,
 * since a `headers.json` may come from a directory the site did not build and every renderer
 * writes the pattern as it is. Segments of letters, digits and `-._~@+` between slashes, none of
 * them `.` or `..`, and `*` only at the end: every host reads such a pattern alike
 * (`patternMatches`), and none holds a space, a line break, `:`, `;`, `{`, `}`, a quote or `%`
 * (Caddy matches a `%` against the escaped path and serves the cleaned one).
 */
const PLAIN_PATH = /^(?!(?:[^/]*\/)*\.{1,2}(?:\/|$))(?:[\w.~@+-]+\/)*(?:[\w.~@+-]+|[\w.~@+-]*\*)$/;
/** Where the build puts a frame document's rule (`frame/<policy>/*`) and the embed page's. */
const FRAME_PATTERN = /^frame\/(?:[^/*]+\/)+\*$/;
const EMBED_PATTERN = "embed/*";
/**
 * A header name: letters, digits and `-`, a letter or digit first, as every registered header is.
 * Other RFC 9110 tokens change the file they are written into: nginx reads a word that starts with
 * `'` as a quoted string and `#` as a comment, and `_headers` reads a line that starts with `!` as
 * a detach and `#` as a comment.
 */
const NAME = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
/**
 * A header value: printable ASCII and HTAB. RFC 9110 allows no other control character, and the
 * bytes above it (`obs-text`) are not sent by the servers' defaults (Node refuses a character
 * above U+00FF, and how a `_headers` host splits U+2028 is not documented).
 */
const VALUE = /^[\t -~]*$/;
/** An http(s) or ws(s) origin, as the URL standard writes one. */
const ORIGIN = /^(?:https?|wss?):\/\/(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;
/**
 * A source a page may need to reach a server the site operates: an http(s) or ws(s) origin, lower
 * case and without its scheme's default port, exactly as `new URL(source).origin` writes it. A
 * browser drops a source it cannot parse (`https://[:]`, a port over 65535).
 */
const isOrigin = (source: string): boolean =>
  ORIGIN.test(source) && URL.canParse(source) && new URL(source).origin === source;
const ORIGIN_FORM = "an http(s) or ws(s) origin (lower case, no default port)";

const headerName = (name: string): string | undefined =>
  NAME.test(name)
    ? undefined
    : `${JSON.stringify(name)} is not a header name: letters, digits and "-", a letter or digit first`;

/**
 * Two names in one `set` that are one header: every host reads a name ignoring case, and Caddy
 * keeps only the later value, so `content-security-policy` would replace a frame's policy.
 */
function namedTwice(names: readonly string[]): string | undefined {
  const seen = new Map<string, string>();
  for (const name of names) {
    const first = seen.get(name.toLowerCase());
    if (first !== undefined)
      return `${JSON.stringify(first)} and ${JSON.stringify(name)} name one header`;
    seen.set(name.toLowerCase(), name);
  }
  return undefined;
}

/** Whether some path matches both patterns, each exact or ending in `*`. */
function overlap(a: string, b: string): boolean {
  const stem = (p: string) => (p.endsWith("*") ? p.slice(0, -1) : p);
  const reaches = (p: string, q: string) =>
    p.endsWith("*") ? stem(q).startsWith(stem(p)) : p === q;
  return reaches(a, b) || reaches(b, a);
}

/** Where a frame's or the embed page's rule must sit, and what its policy may not say. */
function placement(rule: Rule): string | undefined {
  if (rule.frame && rule.embed) return "a rule is a frame's or the embed page's, not both";
  if ((rule.frame === true) !== rule.pattern.startsWith("frame/"))
    return `a frame document's rule is at "frame/<policy>/*", and only it is under "frame/"`;
  if (rule.frame && !FRAME_PATTERN.test(rule.pattern))
    return `${JSON.stringify(rule.pattern)} is not "frame/<policy>/*"`;
  if ((rule.embed === true) !== rule.pattern.startsWith("embed/"))
    return `the embed page's rule is "${EMBED_PATTERN}", and only it is under "embed/"`;
  if (rule.embed && rule.pattern !== EMBED_PATTERN)
    return `${JSON.stringify(rule.pattern)} is not "${EMBED_PATTERN}"`;
  if (!rule.frame && !rule.embed) return undefined;
  // `rulesFor` adds `frame-ancestors` to the end of the policy the rule sets. A browser keeps the
  // first of two in one policy, and after a comma the added one joins the second policy, leaving
  // the first without any: so the name is refused anywhere in the value.
  const policy = rule.set["Content-Security-Policy"];
  if (policy === undefined) return `its set has no "Content-Security-Policy"`;
  if (/frame-ancestors/i.test(policy))
    return `its Content-Security-Policy has frame-ancestors, which rulesFor adds`;
  return undefined;
}

const ruleSchema = refine(
  object({
    pattern: refine(string(), (pattern) =>
      PLAIN_PATH.test(pattern)
        ? undefined
        : `${JSON.stringify(pattern)} is not a path in the directory: letters, digits and "-._~@+" between slashes, no "." or ".." segment, "*" only at the end`,
    ),
    detach: array(refine(string(), headerName)),
    set: refine(
      record(
        refine(string(), (value) =>
          VALUE.test(value)
            ? undefined
            : `${JSON.stringify(value)} is not printable ASCII (a tab is the one other character a header value may hold)`,
        ),
      ),
      (set) =>
        Object.keys(set)
          .map(headerName)
          .find((problem) => problem !== undefined) ?? namedTwice(Object.keys(set)),
    ),
    precompressed: optional(boolean()),
    frame: optional(boolean()),
    embed: optional(boolean()),
  }),
  placement,
);
/** A directive's sources, exactly these. */
const exactly = (source: string) =>
  refine(array(string()), (sources) =>
    sources.length === 1 && sources[0] === source
      ? undefined
      : `${JSON.stringify(sources)} is not ["${source}"]`,
  );
/** What `pageAdditions` writes: `verify` asks a page's policy for these, so nothing weaker. */
const pageSchema = object(
  {
    "frame-src": exactly("'self'"),
    "connect-src": refine(array(string()), (sources) =>
      sources[0] === "'self'" && sources.slice(1).every(isOrigin)
        ? undefined
        : `${JSON.stringify(sources)} is not "'self'" and http(s) or ws(s) origins (lower case, no default port)`,
    ),
    "script-src": exactly("'self'"),
    "img-src": exactly("blob:"),
  },
  { strict: true },
);
const dataSchema = refine(
  object({ headers: literal(1), rules: array(ruleSchema), page: pageSchema }),
  // A path one rule matches no other does: each host joins or picks matching rules its own way
  // (nginx the longest prefix, `_headers` and Caddy every one), so all agree only then.
  ({ rules }) => {
    for (const [i, a] of rules.entries())
      for (const [j, b] of rules.entries())
        if (i < j && overlap(a.pattern, b.pattern))
          return `rules[${i}] (${JSON.stringify(a.pattern)}) and rules[${j}] (${JSON.stringify(b.pattern)}) match the same paths`;
    return undefined;
  },
);

/**
 * A `headers.json`'s content, or an error naming the rule and the field that is wrong: a pattern
 * that is not a plain path in the directory or that matches a path another one matches, a header
 * name (set or detached) other than letters, digits and `-`, a name set twice in a rule (in any
 * case), a value that is not printable ASCII
 * and tabs, a frame's or the embed page's rule that is not where the build puts it or whose
 * `Content-Security-Policy` is missing or has `frame-ancestors`, a `page` other than what
 * `pageAdditions` writes.
 */
export function validateHeadersData(value: unknown): HeadersData {
  const result = validate(dataSchema, value);
  if (!result.ok) throw new Error(`headers.json: ${formatIssues(result.issues)}`);
  return result.value as HeadersData;
}

/**
 * `value` if it is `frame-ancestors` sources separated by spaces, written into a header as it is:
 * none of `;` (another directive), `,` (another policy), CR, LF (another header line) or NUL.
 */
function ancestors(name: "embedAncestors" | "frameAncestors", value: string): string {
  if (value.trim() === "" || /[;,\r\n\0]/.test(value))
    throw new TypeError(
      `rulesFor: ${name} is ${JSON.stringify(value)}, not frame-ancestors sources separated by spaces`,
    );
  return value;
}

/**
 * `base` with slashes at both ends, if each of its segments is unreserved URL characters or `%`,
 * `@`, `+`: it is written into `_headers` lines and nginx and Caddy patterns as it is, where a
 * space or a line break ends the line or the pattern, `*` and `:x` are wildcards, `;`, `{` and `}`
 * end a directive or a block.
 */
export function headerBase(base: string): string {
  const normal = normaliseBase(base);
  if (!/^\/(?:[\w.~%@+-]+\/)*$/.test(normal))
    throw new TypeError(
      `rulesFor: base is ${JSON.stringify(base)}, not a path of letters, digits and "-._~%@+" between slashes`,
    );
  return normal;
}

/**
 * The rules under a base: patterns absolute, the frames and the framed embed's page with their
 * `frame-ancestors`. Where the directory holds the embed page, the frames also allow its
 * ancestors (`*` alone when either list is `*`): every ancestor of a frame must match.
 */
export function rulesFor(data: HeadersData, options: RenderOptions): Rule[] {
  const base = headerBase(options.base);
  const embedAncestors = ancestors("embedAncestors", options.embedAncestors ?? "*");
  let frameAncestors = ancestors("frameAncestors", options.frameAncestors ?? "'self'");
  if (data.rules.some((r) => r.embed)) {
    const sources = new Set(`${frameAncestors} ${embedAncestors}`.split(/\s+/).filter(Boolean));
    frameAncestors = sources.has("*") ? "*" : [...sources].join(" ");
  }
  return data.rules.map(({ frame, embed, ...r }) => {
    if (!frame && !embed) return { ...r, pattern: `${base}${r.pattern}` };
    const set = { ...r.set };
    // Off, an isolated frame's rule is the default's, and still takes away what the site sends.
    if (options.threads === "off" && ISOLATING.some((name) => name in set)) {
      for (const name of ISOLATING) delete set[name];
      set["Cross-Origin-Resource-Policy"] = "same-origin";
    }
    return {
      ...r,
      pattern: `${base}${r.pattern}`,
      detach: [...r.detach, ...(options.xFrameOptions === "detach" ? ["X-Frame-Options"] : [])],
      set: {
        ...set,
        "Content-Security-Policy": `${r.set["Content-Security-Policy"]}; frame-ancestors ${embed ? embedAncestors : frameAncestors}`,
      },
    };
  });
}

/** One step of a pattern: the characters it takes, and whether it takes any number of them, none too. */
interface Step {
  takes(char: string): boolean;
  repeats: boolean;
}

const ANY: Step = { takes: () => true, repeats: true };
const SEGMENT: Step = { takes: (char) => char !== "/", repeats: false };
const SEGMENT_REST: Step = { ...SEGMENT, repeats: true };

/** A pattern's steps: literal text alternates with its wildcards in the split. */
function stepsOf(pattern: string): Step[] {
  return pattern.split(/(\*|:[A-Za-z]\w*)/).flatMap((part, i): Step[] => {
    if (i % 2 === 0) return [...part].map((c) => ({ takes: (char) => char === c, repeats: false }));
    return part === "*" ? [ANY] : [SEGMENT, SEGMENT_REST];
  });
}

/**
 * Whether `pattern` matches `path` as Cloudflare and Netlify read `_headers`: `*` is a splat
 * (any characters, `/` too, or none), `:name` a placeholder (one or more characters of one
 * segment), and every other character is itself. Every host, nginx and Caddy too, reads an
 * exact pattern or one ending in `*` alike: those are the ones `headersData` writes.
 *
 * The pattern is followed in all its places at once, never by backtracking, so the cost is the
 * path's length times the pattern's, whatever the pattern holds; it stops where no place is
 * left, so a long path costs a rule that does not match it the first characters only.
 */
export function patternMatches(pattern: string, path: string): boolean {
  const steps = stepsOf(pattern);
  /** Marks each place that a repeating step reaches from a marked one by taking nothing. */
  const skip = (places: Uint8Array) => {
    steps.forEach((step, i) => {
      if (places[i] && step.repeats) places[i + 1] = 1;
    });
  };
  // `places[i]`: the path read so far can be the first `i` steps' text.
  let places = new Uint8Array(steps.length + 1);
  places[0] = 1;
  skip(places);
  for (const char of path) {
    const next = new Uint8Array(steps.length + 1);
    steps.forEach((step, i) => {
      if (places[i] && step.takes(char)) next[step.repeats ? i : i + 1] = 1;
    });
    // No place left: the rest of the path cannot match, and is not read.
    if (!next.includes(1)) return false;
    places = next;
    skip(places);
  }
  return places[steps.length] === 1;
}

/**
 * The headers a host sends at `path`: the site's own first (`site`), then each rule that
 * matches, in order, detaching and then setting. A name set twice has its values joined by a
 * comma, as Cloudflare does; names are compared without case. `paidia serve` sends these, and
 * `paidia verify` reads a `_headers` file by them.
 */
export function headersAt(
  path: string,
  rules: readonly Rule[],
  site: Record<string, string> = {},
): Record<string, string> {
  const result = new Map<string, { name: string; value: string }>();
  for (const [name, value] of Object.entries(site)) result.set(name.toLowerCase(), { name, value });
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, path)) continue;
    for (const name of rule.detach) result.delete(name.toLowerCase());
    for (const [name, value] of Object.entries(rule.set)) {
      const known = result.get(name.toLowerCase());
      result.set(name.toLowerCase(), { name, value: known ? `${known.value}, ${value}` : value });
    }
  }
  return Object.fromEntries([...result.values()].map((h) => [h.name, h.value]));
}

export interface PageOptions {
  /**
   * Further `connect-src` sources: a server the site operates, as `https://run.example.org`.
   * Each is an http(s) or ws(s) origin, lower case and without its scheme's default port; any
   * other value is a `TypeError`, since a source is written into the policy as it is and
   * `headers.json` holds only origins there (`validateHeadersData`).
   */
  connectSrc?: string[];
}

/** The sources a page with playgrounds adds to its own CSP (same origin as the page, and the given ones). */
export function pageAdditions(options: PageOptions = {}): Record<string, string[]> {
  return pageSources("pageAdditions", options.connectSrc);
}

/** `pageAdditions`, with the caller's name in its errors. */
function pageSources(caller: string, connectSrc: unknown = []): Record<string, string[]> {
  if (!Array.isArray(connectSrc))
    throw new TypeError(`${caller}: connectSrc is ${JSON.stringify(connectSrc)}, not an array`);
  const wrong = connectSrc.find((source) => typeof source !== "string" || !isOrigin(source));
  if (wrong !== undefined)
    throw new TypeError(`${caller}: connectSrc holds ${JSON.stringify(wrong)}, not ${ORIGIN_FORM}`);
  return {
    "frame-src": ["'self'"],
    "connect-src": ["'self'", ...connectSrc],
    "script-src": ["'self'"],
    "img-src": ["blob:"],
  };
}

/**
 * A whole policy for a page with playgrounds whose own scripts, sheets and images are its
 * origin's: `page` is what `headers.json` lists for pages, which `paidia verify` asks a page's policy
 * for. `style-src` is for the sheets of `element/` that a page links. `paidia headers` prints it,
 * and docs/hosts.md says what each part is for.
 */
export function pagePolicy(page: Record<string, string[]> = pageAdditions()): string {
  const own = ["script-src", "style-src", "connect-src", "frame-src", "img-src"];
  return mergeCsp(own.map((name) => `${name} 'self'`).join("; "), page);
}

export interface CdnOptions {
  /**
   * Where the elements and the languages are loaded from, as http(s) URL prefixes ending in `/`.
   * Whitespace, `;`, `,` or a quote is a `TypeError`: it would add a source or a directive.
   */
  cdn: string[];
  /** What `fetch()` may reach for data, one source each (checked as `cdn` is); default the prefixes. */
  connect?: string[];
  /** The page serves the frame documents itself (`configure({ frames: <url> })`): adds `frame-src 'self'`. */
  servedFrames?: boolean;
  /** A theme preset is linked from the CDN: adds its prefixes to `style-src`. */
  styles?: boolean;
  /**
   * The page's `sandbox.network` list (D105). An inline frame inherits the page's policy, so
   * the page's `connect-src` must list the origins too; a frame the site serves has its own
   * policy, and nothing is added for it. The origins are exact (checked by `validateNetwork`).
   */
  network?: string[];
  /**
   * The page's import map, as `importMap` of `@paidia/core/build` gives it (D151): adds its
   * `'sha256-<base64>'` to `script-src`; anything else throws a TypeError.
   */
  importMap?: { hash: string };
}

/**
 * What a page that loads the files from a CDN adds to its policy (docs/plan.md D88): the
 * scripts, the `fetch()` of data (each file is checked by hash, so a CDN is trusted for
 * bytes it cannot change), the images that the page draws (`img-src blob:`, as for a served
 * directory), `frame-src 'self'` only for frames the site serves, a style
 * source only for a linked preset, `connect-src` origins for an inline frame under
 * `sandbox.network`, and the import map's hash (D151). Never `'unsafe-eval'`,
 * `'wasm-unsafe-eval'` or `blob:` for scripts and no `worker-src`: the frames' own policies carry
 * what they need.
 */
export function cdnAdditions(options: CdnOptions): Record<string, string[]> {
  for (const u of options.cdn)
    if (typeof u !== "string" || !/^https?:\/\/[^\s;,'"\0]+$/.test(u) || !URL.canParse(u))
      throw new TypeError(`cdnAdditions: cdn has ${JSON.stringify(u)}, not an http(s) URL prefix`);
  for (const source of options.connect ?? [])
    if (typeof source !== "string" || !/^[^\s;,\0]+$/.test(source))
      throw new TypeError(
        `cdnAdditions: connect has ${JSON.stringify(source)}, not one connect-src source`,
      );
  const prefixes = options.cdn.map((u) => (u.endsWith("/") ? u : `${u}/`));
  const map = options.importMap === undefined ? [] : [options.importMap.hash];
  for (const hash of map)
    if (typeof hash !== "string" || !/^'sha256-[A-Za-z0-9+/]{43}='$/.test(hash))
      throw new TypeError(
        `cdnAdditions: importMap.hash is ${JSON.stringify(hash)}, not the 'sha256-<base64>' that importMap() gives`,
      );
  const additions: Record<string, string[]> = {
    "script-src": [...prefixes, ...map],
    "connect-src": options.connect ?? prefixes,
    "img-src": pageAdditions()["img-src"] as string[],
  };
  if (options.servedFrames) additions["frame-src"] = ["'self'"];
  if (options.styles) additions["style-src"] = prefixes;
  return options.servedFrames ? additions : withPageConnect(additions, options.network ?? []);
}

/**
 * What a page adds to its policy to enforce Trusted Types (docs/plan.md D122): every DOM and
 * script-URL sink takes only a typed value, and only the framework's policies may make one.
 * `paidia` is the kernel's HTML sink (`kernel/html.ts`). A page with other scripts that use a
 * sink lists their policies too (`trusted-types paidia their-policy`).
 */
export const TRUSTED_TYPES_POLICIES = ["paidia", "paidia-loader"] as const;

export function trustedTypesAdditions(policies: readonly string[] = []): Record<string, string[]> {
  return {
    "require-trusted-types-for": ["'script'"],
    "trusted-types": [...new Set([...TRUSTED_TYPES_POLICIES, ...policies])],
  };
}

/** Directives that limit nothing until a policy names them: no other directive stands in for them. */
const NO_FALLBACK = new Set(["require-trusted-types-for", "trusted-types"]);

/** The directives a browser reads for `name`, the first that a policy has. */
const fallbacksOf = (name: string): readonly string[] =>
  name === "frame-src" ? ["frame-src", "child-src", "default-src"] : [name, "default-src"];

/**
 * A page's CSP with the additions merged into it, each source once. The policy is read as a browser
 * reads it: a directive's name in any case, the first of two that are equal, and for a directive it
 * lacks the one that stands in (`child-src`, then `default-src`). A fetch directive that nothing in
 * the policy limits is left out, since adding it would limit it; but not `frame-src`, which every page
 * with playgrounds needs (`paidia verify`). A comma is a `TypeError`: it separates two policies, and
 * each is merged alone.
 */
export function mergeCsp(policy: string, additions: Record<string, string[]>): string {
  if (policy.includes(","))
    throw new TypeError(
      `mergeCsp: the policy holds a ",", which separates two policies: merge each alone`,
    );
  const directives = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [given = "", ...sources] = part.trim().split(/\s+/);
    const name = given.toLowerCase();
    if (name && !directives.has(name)) directives.set(name, sources);
  }
  const read = new Map(directives);
  for (const [name, sources] of Object.entries(additions)) {
    const current = NO_FALLBACK.has(name)
      ? (read.get(name) ?? [])
      : fallbacksOf(name)
          .map((one) => read.get(one))
          .find((found) => found !== undefined);
    if (current === undefined && name !== "frame-src") continue;
    const kept = (current ?? []).filter((s) => s.toLowerCase() !== "'none'");
    directives.set(name, [...new Set([...kept, ...sources])]);
  }
  return [...directives].map(([name, sources]) => [name, ...sources].join(" ")).join("; ");
}

/**
 * What a rule sets for a host that takes no header off a path, where only another value takes the place
 * of the site's: its headers, after the neutral value of each one that isolates a document and that the
 * rule detaches.
 */
const settled = ({ detach, set }: Rule): [name: string, value: string][] => [
  ...Object.entries(NEUTRAL).filter(([name]) => detach.includes(name) && !(name in set)),
  ...Object.entries(set),
];

/**
 * Cloudflare's and Netlify's `_headers`: a pattern, then its headers indented.
 * Both hosts match it against the path they serve, which for an HTML file
 * is the path without `.html`; the frames' patterns end in `*`, so both forms
 * match. Netlify has no detach, a line with `!`, so the file says what Netlify needs too (`settled`).
 */
export function toHeadersFile(list: Rule[]): string {
  const lines: string[] = [];
  for (const rule of list) {
    lines.push(rule.pattern);
    for (const name of rule.detach) lines.push(`  ! ${name}`);
    for (const [name, value] of settled(rule)) lines.push(`  ${name}: ${value}`);
  }
  for (const line of lines)
    if (line.length > 2000)
      throw new Error(`a _headers line is over 2,000 characters: ${line.slice(0, 60)}…`);
  return `${lines.join("\n")}\n`;
}

/** A string in a server's file, quoted, `\` and `"` escaped: nginx and Apache read it as itself. */
const quoted = (text: string): string =>
  `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/**
 * A header value as nginx sends it as it is. nginx reads `$` in an `add_header` value as a
 * variable and has no escape for it, so a value with one is an error.
 */
function nginxValue(rule: Rule, name: string, value: string): string {
  if (value.includes("$"))
    throw new Error(
      `nginx cannot send ${name} at ${rule.pattern}: ${JSON.stringify(value)} holds "$", which nginx reads as a variable`,
    );
  return quoted(value);
}

/** A path as a server that matches the decoded one sees it (nginx, Apache). */
function decodedPath(server: string, path: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    throw new Error(`${server} cannot match ${path}: its "%" escapes are not UTF-8`);
  }
  if ([...decoded].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f))
    throw new Error(`${server} cannot match ${path}: it decodes to a control character`);
  return decoded;
}

/**
 * A `location` prefix as nginx matches it: against the decoded path. A plain prefix is written as
 * it is; one with `%` (from the base) is decoded and quoted.
 */
const nginxPrefix = (prefix: string): string =>
  prefix.includes("%") ? quoted(decodedPath("nginx", prefix)) : prefix;

/**
 * A header value as Caddy sends it as it is: quoted, `"` escaped; a backslash stays itself, as
 * the Caddyfile reads one inside quotes. Caddy replaces `{…}` in a value (a placeholder: the
 * request, the environment, a file) and has no escape that holds in a header value, and it reads
 * a backslash before a quote or at the end as an escape: a value with one of those is an error.
 */
function caddyValue(rule: Rule, name: string, value: string): string {
  if (/[{}]|\\(?="|$)/.test(value))
    throw new Error(
      `Caddy cannot send ${name} at ${rule.pattern}: ${JSON.stringify(value)} holds "{" or "}", which Caddy reads as a placeholder, or a backslash before a quote or at the end`,
    );
  return `"${value.replaceAll('"', '\\"')}"`;
}

/**
 * Whether nginx and Apache send a header with an error answer too. How long a browser keeps an answer is
 * said of a file that is there: a 404 kept for a year outlives the deploy that brings the file (D68).
 */
const onErrors = (name: string): boolean => name !== "Cache-Control";

/**
 * nginx `location` blocks. nginx drops every inherited `add_header` in a
 * location that sets one, so these blocks detach the site's headers by
 * construction: repeat in them any other header the site needs everywhere.
 * A precompressed rule serves `<file>.gz` with `gzip_static`, which distributions and nginx.org
 * build in, behind a proxy too, and sends `Vary: Accept-Encoding`. `brotli_static` is not
 * written: a server without the ngx_brotli module would refuse the whole file. One that has it
 * sets it in its `server` block, and these blocks inherit it.
 */
export function toNginx(list: Rule[]): string {
  return list
    .map((rule) => {
      const location = rule.pattern.endsWith("*")
        ? `location ^~ ${nginxPrefix(rule.pattern.slice(0, -1))}`
        : `location = ${nginxPrefix(rule.pattern)}`;
      const lines = Object.entries(rule.set).map(
        ([name, value]) =>
          `    add_header ${name} ${nginxValue(rule, name, value)}${onErrors(name) ? " always" : ""};`,
      );
      if (rule.precompressed)
        lines.push("    gzip_static on;", "    gzip_proxied any;", "    gzip_vary on;");
      return `${location} {\n${lines.join("\n")}\n}`;
    })
    .join("\n\n")
    .concat("\n");
}

/**
 * The paths of the directory whose rules have these patterns: the folder they share, or where that is the
 * site's root, the patterns themselves, since the site's own files lie there too. Decoded: Caddy
 * matches a path with a `%` against the address as it is spelled, and any other spelling of the folder
 * would reach the site's handlers.
 */
function caddyFiles(patterns: readonly string[]): string[] {
  const [first, ...others] = patterns.map((pattern) => pattern.split("/").slice(0, -1));
  if (first === undefined) return [];
  const end = first.findIndex((name, i) => others.some((folders) => folders[i] !== name));
  const shared = `${first.slice(0, end < 0 ? undefined : end).join("/")}/`;
  return (shared === "/" ? patterns : [`${shared}*`]).map((pattern) => {
    if (!pattern.includes("%")) return pattern;
    const path = decodedPath("Caddy", pattern);
    if (/["\\{}%*]/.test(path.replace(/\*$/, "")))
      throw new Error(
        `Caddy cannot match ${pattern}: a quote, a backslash or one of { } % * has a meaning in its paths`,
      );
    return quoted(path);
  });
}

/**
 * Caddy: a named matcher and a `header` block per rule. Each header is set
 * deferred (`>Name`), after every other handler, so these win over a site's
 * own `header /*` whichever comes first and send one value. A `-Name` in the
 * same block would delete the value just set: Caddy runs deletions after sets.
 *
 * The last rule serves the directory's files (docs/plan.md D218). Caddy runs a `handle` before `abort`,
 * `error`, `respond`, `route`, `reverse_proxy`, `php_fastcgi` and `file_server`, wherever the site writes
 * them, and nothing after it: a site's `php_fastcgi` or `reverse_proxy` by a file's ending would run a
 * package's file of that name on the server, where a page only reads it. It runs before what keeps a
 * site's readers out too, but for a login in the site block. Such a site, and one whose directory lies
 * elsewhere, writes a `handle` with this rule's path before the import (docs/hosts.md): of several Caddy asks
 * the one with the longer path first, and of two with one path the one written first. The files are those
 * of the site's `root`. With a precompressed rule it sends the `.br` or `.gz` beside a file.
 */
export function toCaddy(list: Rule[]): string {
  const files = list.some((rule) => rule.precompressed)
    ? "\tfile_server {\n\t\tprecompressed br gzip\n\t}"
    : "\tfile_server";
  const paths = caddyFiles(list.map((rule) => rule.pattern));
  const [path = ""] = paths;
  const serve =
    paths.length > 1
      ? `@paidia path ${paths.join(" ")}\nhandle @paidia {\n${files}\n}`
      : `handle ${path} {\n${files}\n}`;
  const rules = list.map((rule, i) => {
    const lines = Object.entries(rule.set).map(
      ([name, value]) => `\t>${name} ${caddyValue(rule, name, value)}`,
    );
    // Caddy replaces what a rule sets, so only a name it does not set is detached. It runs a
    // deletion as the response is written, after the site's own `header`, unless that is deferred
    // and this snippet stands in a `route` or a `handle`.
    const detached = rule.detach
      .filter((name) => !(name in rule.set))
      .map((name) => `\nheader @paidia${i} -${name}`)
      .join("");
    return `@paidia${i} path ${rule.pattern}\nheader @paidia${i} {\n${lines.join("\n")}\n}${detached}`;
  });
  return `${[...rules, ...(paths.length > 0 ? [serve] : [])].join("\n\n")}\n`;
}

/**
 * A header value as Apache sends it as it is: quoted, `"` escaped, `%`, which begins a format
 * specifier, doubled, and a backslash four times, since the file's parser and then the header's read an
 * escape. Apache replaces `${NAME}` anywhere in its files, reads a value that begins with `expr=` as an
 * expression, and has no escape for either.
 */
function apacheValue(rule: Rule, name: string, value: string): string {
  const special = value.includes("${") ? "${" : /^expr=/i.exec(value)?.[0];
  if (special !== undefined)
    throw new Error(
      `Apache cannot send ${name} at ${rule.pattern}: it would not send ${JSON.stringify(value)} as it is, but read "${special}" as a variable or an expression`,
    );
  return quoted(value.replaceAll("\\", "\\\\").replaceAll("%", "%%"));
}

/** An `<If>` condition for the paths of a pattern: Apache matches the decoded path. */
function apachePath(pattern: string): string {
  const path = decodedPath("Apache", pattern.replace(/\*$/, ""));
  if (/['"\\*?[\]$%]/.test(path))
    throw new Error(
      `Apache cannot match ${pattern}: a quote, a backslash or one of * ? [ ] $ % has a meaning in its expressions`,
    );
  return pattern.endsWith("*")
    ? `%{REQUEST_URI} -strmatch '${path}*'`
    : `%{REQUEST_URI} == '${path}'`;
}

/**
 * Apache: an `<If>` block per rule, for the directory's `.htaccess` or the site's configuration, with
 * mod_headers (and `AllowOverride FileInfo` for the `.htaccess`). Apache applies `<If>` after every
 * other section, so these win over a site's own `Header`. It keeps two lists of headers and sends both,
 * so a name is taken out of one and set in the other: one value is sent, whichever list the site used.
 * Error answers carry the `always` list alone. The rules set headers alone: what keeps a site's
 * handlers away from the directory is `APACHE_FILES`, which `renderFor` writes.
 */
export function toApache(list: Rule[]): string {
  return list
    .map((rule) => {
      const removed = rule.detach.filter((name) => !(name in rule.set));
      const lines = [
        ...removed.flatMap((name) => [`Header unset ${name}`, `Header always unset ${name}`]),
        ...Object.entries(rule.set).flatMap(([name, value]) => [
          `Header ${onErrors(name) ? "" : "always "}unset ${name}`,
          `Header ${onErrors(name) ? "always " : ""}set ${name} ${apacheValue(rule, name, value)}`,
        ]),
      ];
      return `<If "${apachePath(rule.pattern)}">\n${lines.map((line) => `    ${line}\n`).join("")}</If>`;
    })
    .join("\n\n")
    .concat("\n");
}

/** A header rule as `vercel.json` and `firebase.json` hold one. */
export interface SiteRule {
  source: string;
  headers: { key: string; value: string }[];
}

/**
 * How each host of `SITE_FILES` writes the paths of a pattern that is exact or ends in `*`.
 *
 * Vercel reads path-to-regexp 6: `(.*)` is any characters, and those with a meaning are escaped, of which a base
 * may hold `+`. No `:name*`: then Vercel would read each `:` in a value as a parameter too, and a `/` alone would not match.
 *
 * Firebase Hosting reads a glob, in which `**` as a whole segment is any number of segments, none of which begins with a
 * dot. The build writes no file with such a name (docs/plan.md D68).
 */
const SOURCES: Readonly<Record<SiteFileHost, (pattern: string) => string>> = {
  vercel: (pattern) =>
    pattern
      .replace(/\*$/, "")
      .replace(/[\\:*+?(){}]/g, "\\$&")
      .concat(pattern.endsWith("*") ? "(.*)" : ""),
  firebase: (pattern) => {
    if (/[^/]\*$/.test(pattern))
      throw new Error(
        `Firebase Hosting cannot match ${pattern}: only a whole segment stands for any path there`,
      );
    return pattern.replace(/\*$/, "**");
  },
};

/** A header value as Vercel sends it as it is: it reads `$` as a part of the path, and has no escape for it. */
function vercelValue(rule: Rule, name: string, value: string): string {
  if (value.includes("$"))
    throw new Error(
      `Vercel cannot send ${name} at ${rule.pattern}: ${JSON.stringify(value)} holds "$", which Vercel reads as a part of the path`,
    );
  return value;
}

/**
 * The rules as entries of the list `headers` in the site's file for a host of `SITE_FILES`. By the site's settings
 * both hosts send the embed's page at `embed` too, which `embed/*` does not match: a second entry does.
 */
export const siteRules = (host: SiteFileHost, list: readonly Rule[]): SiteRule[] =>
  list.flatMap((rule) => {
    const headers = settled(rule).map(([key, value]) => ({
      key,
      value: host === "vercel" ? vercelValue(rule, key, value) : value,
    }));
    const patterns = rule.pattern.endsWith(`/${EMBED_PATTERN}`)
      ? [rule.pattern, rule.pattern.replace(/\/\*$/, "")]
      : [rule.pattern];
    return patterns.map((pattern) => ({ source: SOURCES[host](pattern), headers }));
  });

/**
 * One entry per header of each rule, in rule order: `path` (a pattern, exact or ending in
 * `*`), `name`, `value`. A rule's detaches come first, each with `value: null`, which means
 * "remove the header"; then its sets. For a server framework that sends the files itself (Rails,
 * Django, Phoenix, ASP.NET Core): a loop over the list, not a file in a host's syntax
 * (docs/server-frameworks.md).
 */
export function toJson(list: Rule[]): string {
  const entries = list.flatMap((rule) => [
    ...rule.detach.map((name) => ({ path: rule.pattern, name, value: null })),
    ...Object.entries(rule.set).map(([name, value]) => ({ path: rule.pattern, name, value })),
  ]);
  return `${JSON.stringify(entries, null, 2)}\n`;
}

/**
 * The hosts a site can be built for. `none` is a host that sends no headers
 * (GitHub Pages, a bucket, a file server): nothing is rendered for it, and
 * `verify` checks the policies the pages and frames carry in `<meta>`
 * elements instead (docs/hosts.md, D75).
 */
export const HOSTS = [
  "cloudflare",
  "netlify",
  "vercel",
  "firebase",
  "nginx",
  "caddy",
  "apache",
  "none",
] as const;
export type Host = (typeof HOSTS)[number];

/**
 * The hosts that take no header off a path, each as its makers write its name: there a later rule can only give a
 * header another value, which takes the place of an earlier one's (`settled`).
 */
export const NO_DETACH: Readonly<Partial<Record<Host, string>>> = {
  netlify: "Netlify",
  vercel: "Vercel",
  firebase: "Firebase Hosting",
};

/**
 * The hosts whose header rules are part of one JSON file of the whole site, with its usual name. It is the
 * site's own and lies outside of what is built, so the build writes none: `paidia headers --into` joins the
 * directory's rules into it, and `verify` holds it to them (packages/build/site-file.ts, docs/plan.md D254).
 */
export const SITE_FILES = {
  vercel: "vercel.json",
  firebase: "firebase.json",
} as const satisfies Partial<Record<Host, string>>;
export type SiteFileHost = keyof typeof SITE_FILES;
export const hasSiteFile = (host: Host): host is SiteFileHost => host in SITE_FILES;

/** The whole of such a file where the site says nothing else in it. */
const siteText = (host: SiteFileHost, headers: readonly SiteRule[]): string =>
  `${JSON.stringify(host === "vercel" ? { headers } : { hosting: { headers } }, null, 2)}\n`;

/**
 * Apache's own handler for every file of the directory whose `.htaccess` holds this. A site's handler for a
 * name (PHP's for `.php`, a CGI script's) would otherwise run a package's file of that name on the server,
 * where a page only reads it. It goes by the directory, not by the request's path as the rules do: a
 * server may give one directory several addresses. An `<If>` in a `<FilesMatch>` comes after the site's
 * `<FilesMatch>`, `<Location>` and `<If>`, and after an `<If>` in the site's `<FilesMatch>`.
 * docs/hosts.md says what a file in the directory cannot undo.
 */
const APACHE_FILES = `# Every file here is sent as it is, whatever program the site runs for its name. Only for the .htaccess of
# this directory: in the site's configuration it would switch such programs off for the whole site.
<FilesMatch "">
    <If "true">
        SetHandler default-handler
    </If>
</FilesMatch>

`;

/**
 * Each host's file as the build names it in the directory's `headers/`, how its rules are written, and
 * what stands before them (`first`). The build writes no file for a host of `SITE_FILES`.
 */
const FILES: Record<
  Exclude<Host, "none">,
  { file?: string; write: (list: Rule[]) => string; first?: string }
> = {
  cloudflare: { file: "_headers", write: toHeadersFile },
  netlify: { file: "_headers", write: toHeadersFile },
  vercel: { write: (list) => siteText("vercel", siteRules("vercel", list)) },
  firebase: { write: (list) => siteText("firebase", siteRules("firebase", list)) },
  nginx: { file: "nginx.conf", write: toNginx },
  caddy: { file: "Caddyfile", write: toCaddy },
  apache: { file: "htaccess", write: toApache, first: APACHE_FILES },
};

/**
 * The hosts whose pages' headers are the server's own configuration, which no file of the site
 * holds, with the place of the rendered file in the playgrounds directory: where the integrations
 * write it and `verify` reads it. Apache reads its file only there.
 */
export const SERVER_FILES: Readonly<Partial<Record<Host, string>>> = {
  nginx: "headers/nginx.conf",
  caddy: "headers/Caddyfile",
  apache: ".htaccess",
};

/** The names of the files in a directory's `headers/`, each with a host it is for. */
export const headerFiles = (): [file: string, host: Host][] => [
  ...new Map(
    Object.entries(FILES).flatMap(([host, { file }]): [string, Host][] =>
      file === undefined ? [] : [[file, host as Host]],
    ),
  ),
];

/** What a host's file says of the site's own pages, whose policy the directory's rules do not set: in lines. */
export const policyNote = (data: HeadersData): string[] => [
  "For the playgrounds directory. The site's own headers send each page with a playground a",
  `policy that allows at least this (docs/hosts.md, "The page's policy"):`,
  `  Content-Security-Policy: ${pagePolicy(data.page)}`,
];

/**
 * One host's file for a directory served as `options` say: the policy its pages need, as a comment
 * (`pagePolicy`: the file's rules are for the directory alone), for Apache the handler of its files, then
 * the rules (`rulesFor`). For a host of `SITE_FILES` the JSON of a site that has no such file yet, without the
 * comment. The empty string for `none`.
 */
export function renderFor(host: Host, data: HeadersData, options: RenderOptions): string {
  if (host === "none") return "";
  const { first = "", write } = FILES[host];
  const rules = write(rulesFor(data, options));
  if (hasSiteFile(host)) return rules;
  return [...policyNote(data).map((line) => `# ${line}`), "", first + rules].join("\n");
}
