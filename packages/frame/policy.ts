/**
 * The sandbox frames' Content-Security-Policies (docs/plan.md D6, D13, D105), as
 * data both sides use: the build writes them into the frame documents, and the page
 * compares what a frame reports (`listening`) with what it expects of that kind, and
 * refuses another (`sandbox-mismatch`). No imports: the page loads this with the core.
 */
import type { Policy } from "../protocol/manifest.ts";

/** What a page asks for: a worker policy, or the renderer frame (D13). */
export type FrameKind = Policy | "render";

/** The script hash in a policy: the one part a page cannot know before the frame has spoken. */
const SCRIPT_HASH = /'sha256-[A-Za-z0-9+/=]+'/g;
const PLACEHOLDER = "'sha256-HASH'";

/**
 * The origins a site lists in `sandbox.network` (D105): exact origins, checked the same way
 * by the page's `configure`, the build's flags and the frame's policy. Returns them sorted
 * and without repeats, or throws a `TypeError` saying what is wrong with one.
 *
 * Allowed: `https://host[:port]` and `wss://host[:port]` for any host, and `http://` and
 * `ws://` only for `localhost`, `127.0.0.1` and `[::1]` (development). Refused: `*`, a
 * scheme alone, `'self'`, `data:`, `blob:`, a wildcard host, a path (a trailing slash too),
 * a query, a fragment and credentials.
 */
export function validateNetwork(given: unknown, what = "network"): string[] {
  const bad = (message: string): never => {
    throw new TypeError(message);
  };
  if (!Array.isArray(given)) return bad(`${what} must be an array of origins`);
  const out = new Set<string>();
  for (const value of given) {
    if (typeof value !== "string") return bad(`${what}: ${JSON.stringify(value)} is not a string`);
    const shown = JSON.stringify(value);
    if (value === "*" || /^[a-z][a-z0-9+.-]*:\/*$/i.test(value) || value.startsWith("'"))
      return bad(`${what}: ${shown} is not an exact origin (write https://host.example)`);
    if (/^(data|blob|filesystem|about|javascript):/i.test(value))
      return bad(`${what}: ${shown} is not an origin a program may reach`);
    if (value.includes("*")) return bad(`${what}: ${shown} has a wildcard: list each origin`);
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return bad(`${what}: ${shown} is not an origin (write https://host.example)`);
    }
    if (url.username !== "" || url.password !== "") return bad(`${what}: ${shown} has credentials`);
    if (url.search !== "" || url.hash !== "" || value.includes("?") || value.includes("#"))
      return bad(`${what}: ${shown} has a query or a fragment`);
    if (!["https:", "wss:", "http:", "ws:"].includes(url.protocol))
      return bad(`${what}: ${shown} must be https or wss (http and ws for localhost)`);
    if (
      (url.protocol === "http:" || url.protocol === "ws:") &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
      return bad(`${what}: ${shown} is not encrypted: only localhost may use ${url.protocol}`);
    if (value !== url.origin)
      return bad(
        `${what}: ${shown} is not an exact origin: write ${JSON.stringify(url.origin)} (no path, no trailing slash, no default port)`,
      );
    out.add(url.origin);
  }
  return [...out].sort();
}

/** The worker policies, in their meta and header forms; `network` adds `connect-src <origins>` (D105). */
export function policies(
  scriptHash: string,
  options: { network?: readonly string[] } = {},
): Record<Policy, { meta: string; header: string }> {
  const network = options.network ?? [];
  const base = (evaluates: boolean, wasm = true) =>
    [
      "default-src 'none'",
      `script-src 'sha256-${scriptHash}' blob:${wasm ? " 'wasm-unsafe-eval'" : ""}${evaluates ? " 'unsafe-eval'" : ""}`,
      "worker-src blob:",
      ...(network.length > 0 ? [`connect-src ${network.join(" ")}`] : []),
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; ");
  return {
    wasm: { meta: base(false), header: `${base(false)}; sandbox allow-scripts` },
    eval: { meta: base(true), header: `${base(true)}; sandbox allow-scripts` },
    // Plain JavaScript: no WebAssembly either.
    plain: { meta: base(false, false), header: `${base(false, false)}; sandbox allow-scripts` },
  };
}

/**
 * The renderer frame's policy: its script and the renderer module (blob:);
 * styles, images and fonts from inside it; nothing over the network, no
 * eval, no WebAssembly.
 */
export function renderPolicy(scriptHash: string): { meta: string; header: string } {
  const meta = [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}' blob:`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return { meta, header: `${meta}; sandbox allow-scripts` };
}

/**
 * The meta policy a frame of this kind must report, its script hash left out. Only worker
 * frames take a network list: the renderer frame never reaches the network.
 */
export function expectedPolicy(kind: FrameKind, network: readonly string[] = []): string {
  return (kind === "render" ? renderPolicy("HASH") : policies("HASH", { network })[kind]).meta;
}

/**
 * Whether `reported`, the policy a frame says it runs under, is exactly the policy of
 * `kind` (and `network`), apart from the script's hash (one hash, in `script-src`).
 */
export function policyMatches(
  kind: FrameKind,
  reported: string,
  network: readonly string[] = [],
): boolean {
  if ((reported.match(SCRIPT_HASH) ?? []).length !== 1) return false;
  return reported.replace(SCRIPT_HASH, PLACEHOLDER) === expectedPolicy(kind, network);
}

/** The origins a worker policy lists in `connect-src`: what the frame's world lets `fetch` reach. */
export function networkOf(policy: string): string[] {
  const directive = policy
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .find(([name]) => name === "connect-src");
  return directive ? directive.slice(1).filter((s) => /^(https?|wss?):\/\//.test(s)) : [];
}

/**
 * A worker frame document made for a network list from the default document of its kind:
 * its `<meta>` policy replaced by the kind's policy with `connect-src`. The script, pinned
 * by its hash, is the same. The build writes these documents, and the page composes an
 * inline frame's text from the pinned default document the same way (D105).
 */
export function withNetwork(html: string, kind: Policy, network: readonly string[]): string {
  const tag = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(">)/.exec(html);
  if (!tag) throw new Error("the frame document has no Content-Security-Policy meta");
  const hash = (tag[2] as string).match(SCRIPT_HASH);
  if (hash?.length !== 1) throw new Error("the frame document's policy has no single script hash");
  const meta = policies((hash[0] as string).slice("'sha256-".length, -1), { network })[kind].meta;
  return html.replace(tag[0], `${tag[1]}${meta}${tag[3]}`);
}
