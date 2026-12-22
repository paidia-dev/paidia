/**
 * Asks a live site for its documents, for `paidia verify --online` (docs/plan.md D68): what the
 * host, and whatever stands in front of it, sends a reader. It only reads: `GET` with no cookie and
 * no credentials, under a client name that says nothing of who asks, a few requests at a time, each
 * within a time limit. Every request goes to the one origin: a redirect elsewhere is an error, not
 * followed.
 */

/** What the server answers at a path, after redirects within the site. */
export interface Answer {
  status: number;
  /** By lower-case name; the values of a name sent twice are joined by a comma. */
  headers: Readonly<Record<string, string>>;
  body: Buffer;
}

const LIMITS = { atOnce: 4, withinMs: 20_000 };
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

async function get(origin: string, start: string, withinMs: number): Promise<Answer> {
  const signal = AbortSignal.timeout(withinMs);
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
        body: Buffer.from(await response.arrayBuffer()),
      };
    await response.body?.cancel();
    const target = URL.canParse(location, url) ? new URL(location, url) : undefined;
    if (target?.origin !== origin)
      throw new Error(`redirects to ${location}, outside ${origin}: not followed`);
    path = `${target.pathname}${target.search}`;
  }
  throw new Error(`redirects more than ${REDIRECTS} times`);
}

/**
 * A function that asks `origin` for a path (percent-encoded, with its leading slash). It throws an
 * `Error` that says why there is no answer: a redirect elsewhere, no connection, no end in time.
 */
export function askSite(
  origin: string,
  { atOnce, withinMs } = LIMITS,
): (path: string) => Promise<Answer> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (path) => {
    if (running < atOnce) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await get(origin, path, withinMs);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (error.name === "TimeoutError")
        throw new Error(`gives no whole answer within ${withinMs / 1000} s`);
      // `fetch` says "fetch failed"; its cause says why.
      throw error.cause instanceof Error
        ? new Error(`gives no answer: ${error.cause.message}`)
        : error;
    } finally {
      // The one that waited longest takes this one's place.
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
