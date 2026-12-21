/**
 * The stored pieces of a package's files (docs/plan.md D8, D68): a file whole, or its parts. Each
 * is asked for in the built directory's blobs or the package's own directory, and checked against
 * the manifest's sha256 before anything uses it, whoever fetches it: a start (`./files.ts`) or the
 * page ahead of one (`./ahead.ts`).
 */

import { blobName, type FileEntry, PlaygroundError } from "../../protocol/index.ts";
import type { EngineOptions } from "../engine.ts";
import { sha256 } from "../hash.ts";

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

async function requested(url: URL, get: Get, piece: Piece): Promise<Response> {
  const response = await get(url).catch((cause: unknown) => {
    throw new PlaygroundError(
      "network",
      `${piece.path}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { url: url.href },
      { cause },
    );
  });
  if (!response.ok)
    throw new PlaygroundError("network", `${piece.path}: HTTP ${response.status}`, {
      url: url.href,
    });
  return response;
}

async function check(url: URL, piece: Piece, data: ArrayBuffer): Promise<void> {
  const hash = await sha256(data);
  if (hash !== undefined && hash !== piece.hash)
    throw new PlaygroundError(
      "integrity",
      `${piece.path} is not the file the manifest lists (sha256 differs)`,
      { url: url.href },
    );
}

/**
 * One stored piece of `file`, fetched with `get`, read with `read` and checked: into memory for a
 * start that uses it at once, or to keep for later as the browser's Blob, which it may hold on disk.
 */
export async function fetchPiece<Data extends ArrayBuffer | Blob>(
  from: PackageFiles,
  get: Get,
  file: FileEntry,
  piece: Piece,
  read: (response: Response) => Promise<Data>,
): Promise<Data> {
  const url = urlOf(from, file, piece);
  const data = await read(await requested(url, get, piece));
  await check(url, piece, data instanceof Blob ? await data.arrayBuffer() : data);
  return data;
}
