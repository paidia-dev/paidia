// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Whether the site answers (docs/plan.md D247), asked where a file did not load. Apart from
 * `not-loaded.ts`, since the elements' shells ask it themselves: a file fetched only then may be gone too.
 */

/** How long the question may take, in ms. */
const ASK_MS = 5000;

/** The statuses that say a file is not there for this page; some stores answer 403 for a missing one. */
export const ABSENT = [401, 403, 404, 410];

/** What the server says of `url`, without the file; `undefined` if nothing answers. */
export const ask = (url: string): Promise<Response | undefined> =>
  fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(ASK_MS) }).catch(
    () => undefined,
  );

/**
 * The address to ask where none is known: this script's, which is published beside the others. A bundler
 * may write the `file:` address of the source in its place (webpack does), which no page can fetch: then
 * the page's own.
 */
export const siteAddress = (
  here: string | undefined = import.meta.url,
  page: string | undefined = globalThis.location?.href,
): string | undefined => [here, page].find((url) => /^https?:/.test(url ?? ""));

/** Whether the site answers: also that a file is not there, or that it takes no such question for a page (405). */
export async function siteAnswers(): Promise<boolean> {
  const address = siteAddress();
  const answer = address === undefined ? undefined : await ask(address);
  return answer !== undefined && (answer.ok || [...ABSENT, 405].includes(answer.status));
}
