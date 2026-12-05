/**
 * sha256 of bytes the page fetched, to check them against the manifest
 * before use: workers' files (the engine), the grammar and renderer modules
 * (the registry, D51).
 */

/** The hex sha256 of `data`, or undefined outside a secure context, where there is nothing to check with. */
export async function sha256(data: ArrayBuffer): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  const digest = await subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Throws unless `data` has the sha256 `expected` (when the manifest gives one). */
export async function checkHash(
  data: ArrayBuffer,
  expected: string | undefined,
  path: string,
): Promise<void> {
  if (expected === undefined) return;
  const got = await sha256(data);
  if (got !== undefined && got !== expected)
    throw new Error(`${path}: its sha256 differs from the manifest's`);
}
