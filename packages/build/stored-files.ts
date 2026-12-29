/**
 * How a package's worker files are stored (docs/plan.md D19): as they are or as a compressed stream, whole or in
 * parts, and what the manifest says of each. `assemble` stores by it the files that hosts do not compress, and
 * `compact` (./compact.ts) those of a finished package that are left.
 *
 * A file is stored compressed where that saves at least `MIN_SAVING`: as gzip, which every browser unpacks itself, or
 * as brotli, where that saves enough more (`BROTLI_SAVING`, `BROTLI_TOTAL_SAVING`) and only variants that run
 * WebAssembly have the file. Its entry says so (`encoding`) and gives the decoded size, and the page's engine decodes
 * it (docs/protocol.md §1).
 *
 * A file is compressed before it is split, so the parts are pieces of the compressed stream.
 */
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, brotliCompressSync, constants, gzip } from "node:zlib";
import type { Encoding, FileEntry, Manifest } from "../protocol/index.ts";

/**
 * Extensions of the files hosts compress on the wire (Cloudflare: JavaScript,
 * WebAssembly, JSON, HTML, CSS, SVG, plain text, source maps). Any other file
 * goes out as it is stored.
 */
export const HOST_COMPRESSED = new Set([
  "js",
  "mjs",
  "json",
  "wasm",
  "html",
  "css",
  "svg",
  "txt",
  "map",
]);
/** A file is stored compressed only if that makes it at least this much smaller (a fraction). */
export const MIN_SAVING = 0.1;
/** A file is stored as brotli only if that is at least this many bytes smaller than gzip. */
export const BROTLI_SAVING = 32 * 1024;
/**
 * And only if what a page fetches at a time is at least this much smaller so: the files that a start needs together,
 * and a `lazy` one by itself. To unpack them the page opens one more frame and starts a decoder, about 20 ms on each
 * visit: what a line of 200 Mbit/s brings meanwhile.
 */
export const BROTLI_TOTAL_SAVING = 512 * 1024;

const asGzip = promisify(gzip);
const asBrotli = promisify(brotliCompress);

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Whether hosts compress the file at `path` themselves. */
export function hostCompresses(path: string): boolean {
  const dot = path.lastIndexOf(".");
  return dot > path.lastIndexOf("/") && HOST_COMPRESSED.has(path.slice(dot + 1).toLowerCase());
}

/** How a package's variants use a file: whether all of them run WebAssembly, and whether it is `lazy` in all. */
export interface Use {
  wasm: boolean;
  lazy: boolean;
}

/** Notes in `uses` that `variant` has the file at `path`. */
export function noteUse(
  uses: Map<string, Use>,
  path: string,
  variant: { runtime: string; policy?: string | undefined },
  lazy: boolean,
): void {
  const use = uses.get(path) ?? { wasm: true, lazy: true };
  uses.set(path, {
    wasm: use.wasm && variant.runtime === "wasm" && variant.policy !== "plain",
    lazy: use.lazy && lazy,
  });
}

/** How many files are compressed at a time: the threads that Node.js has for it, unless told otherwise. */
const AT_A_TIME = 4;

/** What `work` gives for each item, in their order; it holds only a few of them at a time. */
export async function fewAtATime<T, R>(
  items: readonly T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  const todo = items.entries();
  const next = async () => {
    for (const [i, item] of todo) results[i] = await work(item);
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, next));
  return results;
}

/**
 * A file's compressed streams, each only where it may be worth storing, and what brotli saves over the other. Where
 * brotli's is stored whatever else is fetched with it, there is no other: a build holds many of these.
 */
export interface Streams {
  gzip: Uint8Array | undefined;
  brotli: Uint8Array | undefined;
  saved: number;
}

/**
 * The streams of a file. Brotli, which a page unpacks with WebAssembly, is for the files that only variants with it
 * have (`wasm`). It is at its strongest level, with the largest window of its standard, 16 MiB (RFC 7932).
 */
export async function streamsOf(bytes: Uint8Array, wasm: boolean): Promise<Streams> {
  const params = {
    [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
    [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
    [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
  };
  const small = (stream: Uint8Array | undefined) =>
    stream && stream.byteLength <= bytes.byteLength * (1 - MIN_SAVING) ? stream : undefined;
  const [gzipped, dense] = (
    await Promise.all([
      asGzip(bytes, { level: 9, memLevel: 9 }),
      wasm ? asBrotli(bytes, { params }) : undefined,
    ])
  ).map(small);
  const saved = dense ? (gzipped ?? bytes).byteLength - dense.byteLength : 0;
  return {
    gzip: saved >= BROTLI_TOTAL_SAVING ? undefined : gzipped,
    brotli: saved >= BROTLI_SAVING ? dense : undefined,
    saved,
  };
}

/** What a file is stored as: its compressed stream. */
export interface Packed {
  encoding: Encoding;
  stream: Uint8Array;
}

/** The files of a package that are stored compressed, by path. */
export function packedFiles(
  files: readonly { path: string; lazy: boolean; streams: Streams }[],
): Map<string, Packed> {
  const atStart = files.reduce(
    (sum, { lazy, streams }) => sum + (streams.brotli && !lazy ? streams.saved : 0),
    0,
  );
  const packed = new Map<string, Packed>();
  for (const { path, lazy, streams } of files)
    if (streams.brotli && (lazy ? streams.saved : atStart) >= BROTLI_TOTAL_SAVING)
      packed.set(path, { encoding: "brotli", stream: streams.brotli });
    else if (streams.gzip) packed.set(path, { encoding: "gzip", stream: streams.gzip });
  return packed;
}

/**
 * How the file at `path` is stored: its pieces, itself or parts of at most `partBytes`, and its entry in the manifest.
 * `bytes` are the stored ones; `encoded` says of a compressed stream what it is, and how large the file.
 */
export function storedFile(
  path: string,
  bytes: Uint8Array,
  partBytes: number,
  encoded?: { encoding: Encoding; decoded: number },
): { entry: FileEntry; pieces: (Piece & { bytes: Uint8Array })[] } {
  const sizing = (data: Uint8Array) => ({
    hash: sha256(data),
    bytes: data.byteLength,
    // What a reader downloads of an encoded piece is the piece itself; of another, what a host makes of it.
    compressed: encoded
      ? data.byteLength
      : brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).byteLength,
  });
  if (bytes.byteLength <= partBytes) {
    const entry = { path, ...sizing(bytes), ...encoded };
    return { entry, pieces: [{ path, file: path, hash: entry.hash, bytes }] };
  }
  const parts: NonNullable<FileEntry["parts"]> = [];
  const pieces: (Piece & { bytes: Uint8Array })[] = [];
  for (let at = 0; at < bytes.byteLength; at += partBytes) {
    const data = bytes.subarray(at, at + partBytes);
    const part = { path: `${path}.part${parts.length}`, ...sizing(data) };
    parts.push(part);
    pieces.push({ path: part.path, file: path, hash: part.hash, bytes: data });
  }
  const entry = {
    path,
    hash: sha256(bytes),
    bytes: bytes.byteLength,
    compressed: parts.reduce((n, p) => n + p.compressed, 0),
    ...encoded,
    parts,
  };
  return { entry, pieces };
}

/** A stored piece of a worker's file: the file itself, or a part of it. */
export interface Piece {
  /** Its path in the package. */
  path: string;
  /** The file's path. */
  file: string;
  /** The sha256 of its bytes. */
  hash: string;
}

/** The stored pieces of a file. */
export const piecesOf = (file: FileEntry): Piece[] =>
  (file.parts ?? [file]).map(({ path, hash }) => ({ path, file: file.path, hash }));

/** The files of a manifest's workers, one that several variants have as often. */
export const workerFiles = (manifest: Manifest): FileEntry[] =>
  manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));

/** Every stored piece of a manifest's workers. */
export const pieces = (manifest: Manifest): Piece[] => workerFiles(manifest).flatMap(piecesOf);
