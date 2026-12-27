// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Unpacking a file stored as gzip (docs/protocol.md §1), for the engine in a page, which
 * gives a worker the original bytes. A file stored as brotli goes through `packages/kernel/engine/unpack.ts`,
 * and under Node.js either goes through `packages/conformance/stored.ts`.
 */

/**
 * The unpacked file, as a Blob of `type`. The stored bytes are piped through a
 * decompressor in chunks: a large file never sits in memory as one more
 * buffer than the Blob that results.
 */
export async function gunzipped(stored: Blob, type: string): Promise<Blob> {
  const decoded = await new Response(
    stored.stream().pipeThrough(new DecompressionStream("gzip")),
  ).blob();
  return decoded.slice(0, decoded.size, type);
}
