// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The error of a part of the framework that did not load (docs/plan.md D226, D247), told apart as a
 * package's file is: `file-not-found` where the server answers and the file is not there, as after a new
 * version of the site was published while the page was open, and `network` where nothing answers. The
 * browser's own text, which has the address, is the developer's.
 */
import { PlaygroundError, type PlaygroundErrorCode } from "../protocol/error.ts";

/** How long the question whether the file is there may take, in ms. */
const ASK_MS = 5000;

/** The statuses that say the file is not there for this page; some stores answer 403 for a missing one. */
const ABSENT = [401, 403, 404, 410];

/** The code of a file that the server answered with `status`, no success. */
export const codeOf = (status: number): PlaygroundErrorCode =>
  ABSENT.includes(status) ? "file-not-found" : "network";

/** `what` did not load, for `cause`. */
export const notLoaded = (
  what: string,
  cause: unknown,
  code: PlaygroundErrorCode = "network",
): PlaygroundError =>
  new PlaygroundError(
    code,
    `${what} did not load: ${cause instanceof Error ? cause.message : String(cause)}`,
    {},
    { cause },
  );

const ask = (url: string): Promise<Response | undefined> =>
  fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(ASK_MS) }).catch(
    () => undefined,
  );

/**
 * The same for a script, of which an `import()` does not say why it failed: one request asks. For the
 * address that the browser's text names, if it is on the page's origin or this script's; where it names
 * none (WebKit), for this script, which is published beside the others: if the server answers for it, the
 * other one is not there.
 */
export async function whyNotLoaded(what: string, cause: unknown): Promise<PlaygroundError> {
  const named = /\bhttps?:\/\/[^\s'")]+/.exec(cause instanceof Error ? cause.message : "")?.[0];
  const here = import.meta.url;
  const origin = (url: string) => (URL.canParse(url) ? new URL(url).origin : "");
  if (named !== undefined && ![globalThis.location?.origin, origin(here)].includes(origin(named)))
    return notLoaded(what, cause);
  const answer = await ask(named ?? here);
  if (answer === undefined) return notLoaded(what, cause);
  if (!answer.ok) return notLoaded(what, cause, codeOf(answer.status));
  // A host may answer every address with its start page.
  if (named === undefined || /\bhtml\b/.test(answer.headers.get("content-type") ?? ""))
    return notLoaded(what, cause, "file-not-found");
  // It is there: other bytes than the chunk table's, or a connection that is back.
  const refused = (cause as { code?: unknown } | undefined)?.code === "integrity";
  return notLoaded(what, cause, refused ? "integrity" : "network");
}
