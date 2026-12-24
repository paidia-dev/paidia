/**
 * Asks a live site for its documents, for `paidia verify --online` (docs/plan.md D68), and a remote
 * for what it serves, for `--remote`: what the
 * host, and whatever stands in front of it, sends a reader. It only reads: `GET` with no cookie and
 * no credentials, under a client name that says nothing of who asks, a few requests at a time. A
 * request has a time limit and so has the whole run, and a body is read up to a size: what is at the
 * origin may hang or never end. Every request goes to the one origin: a redirect elsewhere is an
 * error, not followed.
 */

import { type Info, infoSchema, validate } from "../protocol/index.ts";

/** What the server answers at a path, after redirects within the site. */
export interface Answer {
  status: number;
  /** By lower-case name; the values of a name sent twice are joined by a comma. */
  headers: Readonly<Record<string, string>>;
  /** Unpacked; its start alone where it is longer than asked for (`cut`). */
  body: Buffer;
  cut: boolean;
}

/** Requests at a time, the time for one of them, and the time for all. */
const LIMITS = { atOnce: 4, withinMs: 20_000, inAllMs: 600_000 };
/** The redirects followed for one document, all within the site. */
const REDIRECTS = 5;

/** What `siteOrigin` takes, for a caller's message. */
export const ORIGIN = "an http(s) origin with no path and no user name (https://example.org)";

/** `value` as an http(s) origin, a final slash allowed, or `undefined`. */
export function siteOrigin(value: string): string | undefined {
  if (!URL.canParse(value)) return undefined;
  const { href, origin, protocol } = new URL(value);
  return /^https?:$/.test(protocol) && href === `${origin}/` ? origin : undefined;
}

/**
 * `text` with each address in it cut to its origin and path. A query, a fragment or a user name may
 * hold a secret (the token of a login page's address), and what `verify` prints goes to logs.
 */
export const withoutSecrets = (text: string): string =>
  text.replace(/[^\s"<>]+/g, (address) => {
    const end = address.includes("/") ? address.search(/[?#]/) : -1;
    const cut = end < 0 ? address : address.slice(0, end) + (/[,;:)]$/.exec(address)?.[0] ?? "");
    return cut.replace(/\/\/[^/]*@/, "//");
  });

/** A redirect's target, for a message. */
function shown(target: URL | undefined): string {
  if (target === undefined) return "no address";
  const { origin, pathname, protocol } = target;
  return /^https?:$/.test(protocol) ? `${origin}${pathname}` : `a ${protocol} address`;
}

/**
 * Why a request failed: `fetch` says "fetch failed" and its cause why. A name with several addresses
 * gives an error for each, in one that may have no message; an error may have only a code.
 */
function reasonOf(error: Error): string {
  const { cause } = error;
  const told: unknown[] = [cause instanceof AggregateError ? cause.errors[0] : undefined, cause];
  for (const why of told)
    if (why instanceof Error) {
      const text = why.message || (why as NodeJS.ErrnoException).code;
      if (text) return text;
    }
  return error.message || error.name;
}

/** No answer because the time for the whole run was over. */
export class OutOfTime extends Error {}

/** A body's first `atMost` bytes, counted as they are unpacked; the rest is not read. */
async function readUpTo(response: Response, atMost: number): Promise<Pick<Answer, "body" | "cut">> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > atMost) break; // leaving the loop cancels the request
  }
  return { body: Buffer.concat(chunks).subarray(0, atMost), cut: size > atMost };
}

async function get(
  origin: string,
  start: string,
  atMost: number,
  signal: AbortSignal,
): Promise<Answer> {
  let path = start;
  for (let followed = 0; followed <= REDIRECTS; followed++) {
    // The origin and a path, never a URL resolved against it: `//elsewhere/` stays on the site.
    const url = `${origin}${path}`;
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "manual",
      headers: { "User-Agent": "paidia-verify" },
      signal,
    });
    const location = response.headers.get("location");
    if (location === null || ![301, 302, 303, 307, 308].includes(response.status))
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        ...(await readUpTo(response, atMost)),
      };
    await response.body?.cancel();
    const target = URL.canParse(location, url) ? new URL(location, url) : undefined;
    if (target?.origin !== origin)
      throw new Error(`redirects to ${shown(target)}, outside ${origin}: not followed`);
    path = `${target.pathname}${target.search}`;
  }
  throw new Error(`redirects more than ${REDIRECTS} times`);
}

/**
 * A function that asks `origin` for a path (percent-encoded, with its leading slash) and reads the
 * first `atMost` bytes of its body. It throws an `Error` that says why there is no answer: a redirect
 * elsewhere, no connection, no end in time; `OutOfTime` once the time for all requests is over, which
 * runs from this call.
 */
export function askSite(
  origin: string,
  limits: Partial<typeof LIMITS> = {},
): (path: string, atMost: number) => Promise<Answer> {
  const { atOnce, withinMs, inAllMs } = { ...LIMITS, ...limits };
  const all = AbortSignal.timeout(inAllMs);
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (path, atMost) => {
    if (running < atOnce) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      const signal = AbortSignal.any([all, AbortSignal.timeout(withinMs)]);
      return await get(origin, path, atMost, signal);
    } catch (error) {
      if (all.aborted) throw new OutOfTime(`the ${inAllMs / 1000} s for the whole run were over`);
      if (!(error instanceof Error)) throw error;
      if (error.name === "TimeoutError")
        throw new Error(`gives no whole answer within ${withinMs / 1000} s`);
      const text =
        error.cause === undefined ? error.message : `gives no answer: ${reasonOf(error)}`;
      throw new Error(withoutSecrets(text));
    } finally {
      // The one that waited longest takes this one's place.
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/** What `remoteAddress` takes, for a caller's message. */
export const REMOTE_ADDRESS = "a remote's address, as configure({ remotes }) has it (wss://…)";

/** `value` as a remote's address, or `undefined`. */
export function remoteAddress(value: string): URL | undefined {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || !/^wss?:$/.test(url.protocol)) return undefined;
  return url.username || url.password || url.search || url.hash ? undefined : url;
}

/** What the remote at `address` says it serves (`GET <address>info`); an `Error` says why it says nothing. */
export async function askRemote(address: URL): Promise<Info> {
  const { host, pathname, protocol } = address;
  const ask = askSite(`${protocol === "wss:" ? "https" : "http"}://${host}`);
  const { status, body, cut } = await ask(`${pathname}info`, 1024 * 1024);
  if (status !== 200) throw new Error(`answers ${pathname}info with ${status}`);
  let said: unknown;
  try {
    said = cut ? undefined : JSON.parse(body.toString("utf8"));
  } catch {
    // no JSON
  }
  const info = validate(infoSchema, said);
  if (!info.ok) throw new Error(`answers ${pathname}info with what no remote says`);
  return info.value;
}
