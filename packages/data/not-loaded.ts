// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The error of a part of the framework that did not load (docs/plan.md D226, D247), told apart as a
 * package's file is: `file-not-found` where the server answers and the file is not there, as after a new
 * version of the site was published while the page was open, and `network` where nothing answers. The
 * browser's own text, which has the address, is the developer's.
 */
import { PlaygroundError, type PlaygroundErrorCode } from "../protocol/error.ts";
import { ABSENT, ask, siteAddress, siteAnswers } from "./site-answers.ts";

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

/** The address in an error's text: a whole one, or a path from the root (Turbopack's). */
const NAMED = /(\bhttps?:\/\/[^\s'")]+)|(?:^|[\s'"(])(\/[^\s'"/)][^\s'")]*)/;

/**
 * The same for a script, of which an `import()` does not say why it failed: one request asks. For the
 * address that the error's text names, if it is on the page's origin or this script's; where it names
 * none (WebKit), for the site (`siteAddress`): if the server answers, the script is not there.
 */
export async function whyNotLoaded(what: string, cause: unknown): Promise<PlaygroundError> {
  const said = NAMED.exec(cause instanceof Error ? cause.message : "");
  const page = globalThis.location?.origin;
  const address = said?.[1] ?? `${page}${said?.[2]}`;
  if (!said || !URL.canParse(address))
    return notLoaded(what, cause, (await siteAnswers()) ? "file-not-found" : "network");
  const { origin } = new URL(address);
  const own = siteAddress();
  if (origin !== page && (own === undefined || origin !== new URL(own).origin))
    return notLoaded(what, cause);
  const answer = await ask(address);
  if (answer === undefined) return notLoaded(what, cause);
  if (!answer.ok) return notLoaded(what, cause, codeOf(answer.status));
  // A host may answer every address with its start page.
  if (/\bhtml\b/.test(answer.headers.get("content-type") ?? ""))
    return notLoaded(what, cause, "file-not-found");
  // It is there: other bytes than the chunk table's, or a connection that is back.
  const refused = (cause as { code?: unknown } | undefined)?.code === "integrity";
  return notLoaded(what, cause, refused ? "integrity" : "network");
}
