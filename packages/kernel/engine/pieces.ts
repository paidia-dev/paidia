/**
 * The stored pieces of a package's files (docs/plan.md D8, D68): a file whole, or its parts. Each
 * is asked for in the built directory's blobs or the package's own directory, and checked against
 * the manifest's sha256 before anything uses it, whoever fetches it: a start (`./files.ts`) or the
 * page ahead of one (`./ahead.ts`).
 */

import { blobName, type FileEntry } from "../../protocol/index.ts";
import type { EngineOptions } from "../engine.ts";
import { fetchChecked } from "../fetched.ts";

/** Where a package's files are, and what fetches them (default: the page's `fetch`). */
export type PackageFiles = Pick<EngineOptions, "manifest" | "base" | "blobs" | "fetch">;

/** One stored piece of a file, as the manifest lists it. */
export type Piece = Pick<FileEntry, "path" | "hash" | "bytes" | "compressed">;

/** The stored pieces of a file: its parts, or the file itself. */
export const piecesOf = (file: FileEntry): readonly Piece[] => file.parts ?? [file];

type Get = (url: URL) => Promise<Response>;

const urlOf = (from: PackageFiles, file: FileEntry, piece: Piece): URL =>
  from.blobs
    ? new URL(blobName(piece.hash, file.path), from.blobs)
    : new URL(piece.path, from.base);

/** How many bytes of a piece came so far, as they are stored: unpacked where the server compresses them. */
export type Came = (bytes: number) => void;

/** `response`, whose body says how much of it came while it is read. */
function counted(response: Response, came: Came): Response {
  if (!response.body) return response;
  const body = response.body.getReader();
  let bytes = 0;
  // Not a `TransformStream`: Firefox warns the console of a page that pipes a fetched body through one.
  const count = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(out) {
      const { done, value } = await body.read();
      if (done) return out.close();
      bytes += value.byteLength;
      came(bytes);
      out.enqueue(value);
    },
    cancel: (reason) => body.cancel(reason),
  });
  return new Response(count);
}

/**
 * One stored piece of `file`, fetched with `get`, read with `read` and checked: into memory for a
 * start that uses it at once, or to keep for later as the browser's Blob, which it may hold on disk.
 * `came` hears of it on its way: nothing uses the bytes before the whole piece is checked.
 */
export async function fetchPiece<Data extends ArrayBuffer | Blob>(
  from: PackageFiles,
  get: Get,
  file: FileEntry,
  piece: Piece,
  read: (response: Response) => Promise<Data>,
  came: Came,
): Promise<Data> {
  const { path: name, hash } = piece;
  return fetchChecked(urlOf(from, file, piece), { name, hash, get }, (response) =>
    read(counted(response, came)),
  );
}
