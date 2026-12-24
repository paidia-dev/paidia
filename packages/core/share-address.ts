/**
 * A playground's part of the page's address (docs/plan.md D105): `#pg.<id>=…`, or `#pg=…` where it has
 * no `id`, beside the page's own fragment and other playgrounds' parts. The `share` feature reads and
 * writes the program in it; the element asks only whether there is one, before it has loaded anything.
 */

/** How a playground's part of the fragment starts: its `id`, written as an address writes it. */
export const sharePrefix = (id: string | undefined): string =>
  `pg${id ? `.${encodeURIComponent(id)}` : ""}=`;

/** What the page's address carries for the playground of this `id`, if anything. */
export function sharedPart(id: string | undefined): string | undefined {
  if (typeof location === "undefined") return undefined;
  const prefix = sharePrefix(id);
  return location.hash
    .slice(1)
    .split("&")
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}
