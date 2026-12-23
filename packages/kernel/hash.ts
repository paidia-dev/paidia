/**
 * What the page checks of a file it fetched before using it: the sha256 against the
 * manifest's (workers' files in the engine; the grammar, renderer modules and catalogues
 * in the package index, D51), and the HTTP status. Under a pin every file is checked: one with no
 * listed hash, or a page with nothing to check with, is refused.
 */
import { PlaygroundError } from "../protocol/error.ts";

/** Why a request for a file failed, as a `PlaygroundError`. */
export function httpError(url: URL, status: number): PlaygroundError {
  return new PlaygroundError("network", `${url.pathname}: HTTP ${status}`, { url: url.href });
}

/** The hex sha256 of `data`, or undefined outside a secure context, where there is nothing to check with. */
export async function sha256(data: ArrayBuffer): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  const digest = await subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Throws unless `data` has the sha256 `expected`. `pinned`: the site pinned the `index.json`
 * the hash comes from (D51, D88), so a file with no listed hash, or a page without
 * `crypto.subtle` (outside a secure context), is refused (`integrity`). Unpinned, either passes:
 * there is nothing to check against or with.
 */
export async function checkHash(
  data: ArrayBuffer,
  expected: string | undefined,
  path: string,
  pinned = false,
): Promise<void> {
  if (expected === undefined) {
    if (pinned)
      throw new PlaygroundError(
        "integrity",
        `${path}: the pinned directory lists no sha256 for it, so it cannot be checked`,
      );
    return;
  }
  const got = await sha256(data);
  if (got === undefined && pinned)
    throw new PlaygroundError(
      "integrity",
      `${path}: this page has no crypto.subtle (it is not a secure context: use https), so it cannot be checked against the pinned directory`,
    );
  if (got !== undefined && got !== expected)
    throw new Error(`${path}: its sha256 differs from the manifest's`);
}
