// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a link in somebody's words may be (docs/plan.md D115): one rule for the page's HTML sink
 * (`packages/kernel/html.ts`) and for a note's text with no renderer (`note-text.ts`).
 */

/**
 * RIGHT-TO-LEFT OVERRIDE, left out of every text (D115): it alone draws a host's letters backwards,
 * and 63 of them exhaust the depth of the bidirectional algorithm, so that no isolate holds.
 */
export const OVERRIDE = "\u202e";

/** The most a link's query and fragment may hold before it is shown as text (D115). */
export const LINK_EXTRA_MAX = 64;

/**
 * The address a link opens and the host it shows, both of one parsed URL: `https:x.org/..` has
 * the host `x.org` alone, and is a path of the site when a page of the same scheme resolves it.
 * The host is ASCII, as the URL parser gives it. Undefined for a link that is text, because a server
 * could put what it saw in it: one whose query and fragment together are longer than
 * `LINK_EXTRA_MAX`, one with a user name or a password, and one that is not a URL.
 */
export function linkOf(
  address: string,
): { readonly href: string; readonly host: string } | undefined {
  if (!URL.canParse(address)) return undefined;
  const url = new URL(address);
  if (url.username !== "" || url.password !== "") return undefined;
  if (url.search.length + url.hash.length > LINK_EXTRA_MAX) return undefined;
  return { href: url.href, host: url.host };
}
