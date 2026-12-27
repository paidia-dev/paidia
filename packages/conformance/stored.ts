/**
 * A package's stored files unpacked under Node.js (docs/protocol.md §1), as a page's engine does it before a
 * worker gets them, and stopped, as there, past the size that the manifest lists. Node has brotli itself, where a
 * page needs a decoder of the framework's.
 */
import { promisify } from "node:util";
import { brotliDecompress, brotliDecompressSync, gunzip, gunzipSync } from "node:zlib";
import type { Encoding } from "../protocol/index.ts";

/** How a file is stored, as its entry in the manifest says. */
export interface Stored {
  encoding: Encoding;
  /** The size it unpacks to. */
  decoded: number;
}

const LATER = { gzip: promisify(gunzip), brotli: promisify(brotliDecompress) };
const NOW = { gzip: gunzipSync, brotli: brotliDecompressSync };

const options = ({ decoded }: Stored) => ({ maxOutputLength: Math.max(1, decoded) });

/** What `error` of Node's says, in words for a package's author. */
const told = (error: unknown, { decoded }: Stored): unknown =>
  (error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE"
    ? new Error(`it decodes to more than ${decoded} bytes, which the manifest lists`)
    : error;

/** The last four bytes of a gzip file: the size of its last stream. */
const lastSize = ({ buffer, byteOffset, length }: Uint8Array): number =>
  new DataView(buffer, byteOffset + length - 4, 4).getUint32(0, true);

/**
 * `whole`, which `stored` unpacked to. Node joins the gzip streams that lie one after the other in a file, and a browser
 * refuses what follows the first.
 */
function oneStream<Bytes extends Uint8Array>(
  whole: Bytes,
  stored: Uint8Array,
  { encoding }: Stored,
): Bytes {
  if (encoding === "gzip" && lastSize(stored) !== whole.length)
    throw new Error("something follows its gzip stream, which a browser refuses");
  return whole;
}

/** The unpacked file, of the type `mime`. */
export async function unpacked(stored: Blob, how: Stored, mime = ""): Promise<Blob> {
  const bytes = new Uint8Array(await stored.arrayBuffer());
  const whole = await LATER[how.encoding](bytes, options(how)).catch((error: unknown) => {
    throw told(error, how);
  });
  return new Blob([oneStream(whole, bytes, how)], { type: mime });
}

/** The same for bytes, at once. */
export function unpackedSync(stored: Uint8Array, how: Stored): Uint8Array {
  let whole: Uint8Array;
  try {
    whole = NOW[how.encoding](stored, options(how));
  } catch (error) {
    throw told(error, how);
  }
  return oneStream(whole, stored, how);
}
