// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the network switch changes in a frame's policy (docs/plan.md D105, D119): a worker
 * frame for a list of origins has the default's policy and `connect-src <origins>`. The
 * page expects it of the frame (`policyMatches` with `connectSrc`), the build writes it
 * (`withNetwork`), the frame reads its list back from its own policy (`networkOf`), and a
 * page that serves an inline frame lists the origins in its own (`headers`).
 */
import type { Policy } from "../../protocol/manifest.ts";
import { policies, SCRIPT_HASH } from "../frame/policy.ts";

/** The directive a worker frame for `network` carries beyond the default's: none for no list. */
export function connectSrc(network: readonly string[]): string[] {
  return network.length > 0 ? [`connect-src ${network.join(" ")}`] : [];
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
  const meta = policies((hash[0] as string).slice("'sha256-".length, -1), {
    extra: connectSrc(network),
  })[kind].meta;
  return html.replace(tag[0], `${tag[1]}${meta}${tag[3]}`);
}

/**
 * `additions` (a page's CSP sources by directive) with the origins of `network` in
 * `connect-src`: an inline frame inherits the page's policy, so the page must list them too.
 */
export function withPageConnect(
  additions: Record<string, string[]>,
  network: readonly string[],
): Record<string, string[]> {
  if (network.length === 0) return additions;
  return {
    ...additions,
    "connect-src": [...new Set([...(additions["connect-src"] ?? []), ...network])],
  };
}
