/**
 * How the page fetches a file of a built directory (docs/plan.md D51, D88, D226): one function asks for
 * it, looks at the answer, reads it and checks its sha256 against the one its index or manifest lists,
 * before anything uses it. It fails with one of two codes, each with the address (`url`):
 *
 * - `network`: no answer, an answer that is an error, or a connection that was lost on the way. A
 *   request that the page's own policy refused says what to add to it (`policy.ts`).
 * - `integrity`: the file came and is another than the one listed. Under a pin a file with no listed
 *   hash, and a page with nothing to check with, are refused too.
 *
 * The ticket for a site's remote is asked for by it too (`launch-remote.ts`, D93); nothing lists a hash of that.
 */
import { codeOf } from "../data/not-loaded.ts";
import { PlaygroundError, type PlaygroundErrorCode } from "../protocol/error.ts";
import { own } from "../protocol/freeze.ts";
import type { SourceFetch } from "./config.ts";
import { watchPolicy } from "./policy.ts";

/** A file as an index or a manifest lists it, and how it is asked for. */
export interface Asked {
  /** What an error calls it: its path. */
  readonly name: string;
  /** Its sha256 (hex), if one is listed. */
  readonly hash?: string | undefined;
  /** What lists it (default: the manifest). */
  readonly listedBy?: "index" | "manifest";
  /** The site pinned the `index.json` that the hash comes from. */
  readonly pinned?: boolean;
  /** Fetches it (default: the page's `fetch`): the source's own function (D251), or the page's with options. */
  readonly get?: SourceFetch | undefined;
}

/** The hex sha256 of `data`, or undefined outside a secure context, where there is nothing to check with. */
export async function sha256(data: ArrayBuffer): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  const digest = await subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The digests a Subresource Integrity value names, the strongest first. */
const PIN_DIGESTS = ["sha512", "sha384", "sha256"] as const;

/** A base64 text as its letters alone: the URL's alphabet is the same hash, and so is one without its padding. */
const letters = (base64: string): string =>
  base64.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");

/**
 * Whether `data` is the file that `pin` (a Subresource Integrity value) names, judged as a browser judges:
 * by the strongest digest the pin has, any of whose hashes may be the file's. Undefined where the page has
 * nothing to check with.
 */
export async function fitsPin(data: ArrayBuffer, pin: string): Promise<boolean | undefined> {
  const subtle = globalThis.crypto?.subtle;
  const hashes = pin.split(" ");
  const digest = PIN_DIGESTS.find((name) => hashes.some((hash) => hash.startsWith(`${name}-`)));
  if (!subtle || digest === undefined) return undefined;
  const bytes = new Uint8Array(await subtle.digest(`SHA-${digest.slice(3)}`, data));
  const got = letters(btoa(String.fromCharCode(...bytes)));
  return hashes.some(
    (hash) => hash.startsWith(`${digest}-`) && letters(hash.slice(digest.length + 1)) === got,
  );
}

/** Throws `integrity` unless `data` is the file listed; with nothing to check against or with, only under a pin. */
async function check(url: URL, asked: Asked, data: ArrayBuffer): Promise<void> {
  const { name, hash, listedBy = "manifest", pinned = false } = own(asked);
  const refuse = (why: string): never => {
    throw new PlaygroundError("integrity", `${name}${why}`, { url: url.href });
  };
  if (hash === undefined) {
    if (pinned) refuse(": the pinned directory lists no sha256 for it, so it cannot be checked");
    return;
  }
  const got = await sha256(data);
  if (got === undefined && pinned)
    refuse(
      ": this page has no crypto.subtle (it is not a secure context: use https), so it cannot be checked against the pinned directory",
    );
  if (got !== undefined && got !== hash)
    refuse(` is not the file the ${listedBy} lists (sha256 differs)`);
}

/** The file at `url`, read with `read` and checked. */
export async function fetchChecked<Data extends ArrayBuffer | Blob>(
  url: URL,
  asked: Asked,
  read: (response: Response) => Promise<Data>,
): Promise<Data> {
  // The own keys: no `get` or `hash` that a script put on every object is read.
  const { name, get } = own(asked);
  // A site's function may also throw at the call.
  const ask = async (): Promise<Response> => (get === undefined ? fetch(url) : get(url));
  const failed = (
    why: string,
    options?: { cause: unknown },
    code: PlaygroundErrorCode = "network",
  ): PlaygroundError => new PlaygroundError(code, `${name}: ${why}`, { url: url.href }, options);
  const said = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
  const policy = watchPolicy("connect-src", url);
  let data: Data;
  try {
    const response = await ask().catch(async (cause: unknown) => {
      throw failed((await policy.refused()) ?? said(cause), { cause });
    });
    if (!response.ok) throw failed(`HTTP ${response.status}`, undefined, codeOf(response.status));
    data = await read(response).catch((cause: unknown) => {
      throw failed(`the connection was lost (${said(cause)})`, { cause });
    });
  } finally {
    policy.end();
  }
  await check(url, asked, data instanceof Blob ? await data.arrayBuffer() : data);
  return data;
}

/** The bytes of the file at `url`, checked. */
export const fetchBytes = (url: URL, asked: Asked): Promise<ArrayBuffer> =>
  fetchChecked(url, asked, (response) => response.arrayBuffer());

/** The JSON of a file's bytes. Anything else (a host that answers every address with a page, say) is `package-invalid`. */
export async function jsonOf(url: URL, name: string, bytes: ArrayBuffer): Promise<unknown> {
  try {
    return await new Response(bytes).json();
  } catch (cause) {
    throw new PlaygroundError(
      "package-invalid",
      `${name}: what came is not JSON (${cause instanceof Error ? cause.message : String(cause)})`,
      { url: url.href },
      { cause },
    );
  }
}
