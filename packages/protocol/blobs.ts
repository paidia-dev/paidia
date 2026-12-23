// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Where a built directory stores a package's worker files (docs/plan.md
 * D68): `blobs/<sha256>.<extension>`, from the hash the manifest lists. A
 * part takes its file's extension, so a host compresses it as it would the
 * whole. An `.mjs` file is stored as `.js`: nginx's own list of types lacks `.mjs`, so it would send
 * such a file with no type and uncompressed. Every file is stored once, whichever package or variant
 * lists it.
 */

/** The name of the stored piece with this sha256, for the file at `path` (a part's path included). */
export function blobName(hash: string, path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.part\d+$/, "");
  const extension = /\.([A-Za-z0-9]{1,16})$/.exec(name)?.[1]?.toLowerCase();
  return extension === undefined ? hash : `${hash}.${extension === "mjs" ? "js" : extension}`;
}
