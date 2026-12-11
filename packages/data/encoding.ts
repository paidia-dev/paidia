// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Decoding a stored file (docs/protocol.md §1): `assemble` gzips the files
 * hosts would not compress, and whoever hands the files to a worker (the
 * engine in a page, the conformance kit's Node host) decodes them here, so
 * the worker sees the original bytes.
 */
import type { Encoding } from "../protocol/index.ts";

/**
 * The decoded file, as a Blob of `type`. The stored bytes are piped through a
 * decompressor in chunks: a large file never sits in memory as one more
 * buffer than the Blob that results.
 */
export async function decodeBlob(stored: Blob, encoding: Encoding, type: string): Promise<Blob> {
  switch (encoding) {
    case "gzip": {
      const decoded = await new Response(
        stored.stream().pipeThrough(new DecompressionStream("gzip")),
      ).blob();
      return decoded.slice(0, decoded.size, type);
    }
  }
}
