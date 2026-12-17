// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The network switch's rules (docs/plan.md D105, D119, D134): the origins a site lists in
 * `sandbox.network`. In the page's first script with the other switches' rules, so that
 * `configure()` throws at the call; no imports but types.
 */
import type { SwitchRules } from "../switch.ts";

/** The switch's key in `configure({ sandbox })` and in the build's options. */
export interface NetworkOption {
  /**
   * Origins programs may reach, exact (`https://api.example.org`, `wss://…`; `http://localhost`
   * for development); none by default. A listed origin can send what programs send it and can
   * supply code: list only hosts you trust to serve code. The build must be given the same
   * list (`paidia site --network`), or the page refuses its frames (`sandbox-mismatch`).
   */
  network?: readonly string[];
}

/**
 * The origins a site lists in `sandbox.network` (D105): exact origins, checked the same way
 * by the page's `configure`, the build's flags and the frame's policy. Returns them frozen, sorted
 * and without repeats, or throws a `TypeError` saying what is wrong with one.
 *
 * Allowed: `https://host[:port]` and `wss://host[:port]` for any host, and `http://` and
 * `ws://` only for `localhost`, `127.0.0.1` and `[::1]` (development). Refused: `*`, a
 * scheme alone, `'self'`, `data:`, `blob:`, a wildcard host, a path (a trailing slash too),
 * a query, a fragment and credentials. A host is labels of letters, digits and hyphens, or an
 * IPv6 literal: what a CSP host source holds.
 */
export function validateNetwork(given: unknown, what = "network"): readonly string[] {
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
    // A URL's host may hold them, and a policy would read them as its own: `;` ends a directive,
    // `,` a policy, and quotes make a keyword.
    if (/[;,"']/.test(url.host))
      return bad(`${what}: ${shown} has ; , " or ' in its host, which a policy cannot hold`);
    // What a CSP host source holds: labels of letters, digits and hyphens, or an IPv6 literal.
    if (!/^(?:[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*|\[[0-9A-Fa-f:.]+\])$/.test(url.hostname))
      return bad(`${what}: ${shown} has a host a policy cannot hold (letters, digits, - and .)`);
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
  return Object.freeze([...out].sort());
}

export const network = Object.freeze<SwitchRules<readonly string[], "launcher">>({
  id: "network",
  default: Object.freeze([]),
  validate: validateNetwork,
  stricter: (next, current) => next.every((origin) => current.includes(origin)),
  describe: (value) => `[${[...value].sort().join(" ")}]`,
  remedy: "give `paidia site` (`--network`) and configure the same list",
  loads: (value) => value.length > 0,
  at: "engine",
  hook: "launcher",
});
