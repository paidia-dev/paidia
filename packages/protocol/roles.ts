// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A package's workers by role (docs/plan.md D113; docs/protocol.md §3.1 `serves`): which
 * workers a role needs, and what a reader downloads for it. One module for the build (the
 * index's `variants[].roles`) and the host (Run's size label, the engine's fetch), so both
 * count the same: a file two workers list is stored once under `blobs/<hash>` and counts once.
 */
import type { FileEntry, Manifest, Variant } from "./manifest.ts";

/** What a worker does for the page: `outputs` runs Run and the other outputs, `lsp` answers the editor. */
export type Role = "outputs" | "lsp";

/** Every role, in the order a start names them. */
export const ROLES: readonly Role[] = ["outputs", "lsp"];

/**
 * The indices (in `manifest.workers`) of the workers `roles` need. A role no worker serves is
 * answered by the first worker, as the router does (docs/protocol.md §4.3).
 */
export function workersFor(manifest: Pick<Manifest, "workers">, roles: Iterable<Role>): number[] {
  const wanted = new Set<number>();
  for (const role of roles) {
    const serving = manifest.workers.flatMap((w, i) => (w.serves.includes(role) ? [i] : []));
    if (serving.length > 0) for (const i of serving) wanted.add(i);
    else if (manifest.workers.length > 0) wanted.add(0);
  }
  return [...wanted].sort((a, b) => a - b);
}

/** The roles some worker of `manifest` serves. */
export function rolesServed(manifest: Pick<Manifest, "workers">): Role[] {
  return ROLES.filter((role) => manifest.workers.some((w) => w.serves.includes(role)));
}

/** The stored pieces of a file: its parts, or the file itself. */
export function storedPieces(file: FileEntry): { hash: string; compressed: number }[] {
  return file.parts ?? [{ hash: file.hash, compressed: file.compressed }];
}

/**
 * What the given variants download together: each stored piece once, whichever worker or file
 * lists it (`bytes`, compressed); and the part of that fetched before the first Run, the pieces
 * of files not marked `lazy` (`runBytes`).
 */
export function distinctBytes(variants: readonly (Variant | undefined)[]): {
  bytes: number;
  runBytes: number;
} {
  const pieces = new Map<string, { compressed: number; lazy: boolean }>();
  for (const variant of variants)
    for (const file of variant?.files ?? [])
      for (const piece of storedPieces(file)) {
        const seen = pieces.get(piece.hash);
        pieces.set(piece.hash, {
          compressed: piece.compressed,
          lazy: (seen?.lazy ?? true) && file.lazy === true,
        });
      }
  let bytes = 0;
  let runBytes = 0;
  for (const { compressed, lazy } of pieces.values()) {
    bytes += compressed;
    if (!lazy) runBytes += compressed;
  }
  return { bytes, runBytes };
}

/**
 * The variant at `index` of each worker, or its last: the i-th way to run (the engine's choice
 * when a worker has fewer variants). `undefined` for a worker with none (it runs on a remote).
 */
export function variantsAt(
  manifest: Pick<Manifest, "workers">,
  index: number,
): (Variant | undefined)[] {
  return manifest.workers.map((w) => w.variants[Math.min(index, w.variants.length - 1)]);
}

/**
 * The host features (`variants[].features`, D84) the package's first variants declare that the
 * variants at `index` lack: what a reader whose browser runs a fallback does without (D94).
 * Empty at the first variant, and for a package whose variants declare the same features.
 */
export function lackedFeatures(manifest: Pick<Manifest, "workers">, index: number): string[] {
  if (index === 0) return [];
  const lacking = new Set<string>();
  const chosen = variantsAt(manifest, index);
  for (const [i, w] of manifest.workers.entries()) {
    const have = new Set(chosen[i]?.features ?? []);
    for (const f of w.variants[0]?.features ?? []) if (!have.has(f)) lacking.add(f);
  }
  return [...lacking];
}

/**
 * What the reader downloads for `roles` at variant `index`: the workers those roles need, each
 * file once. `skip` names workers that run elsewhere (on a remote) and download nothing.
 */
export function roleBytes(
  manifest: Pick<Manifest, "workers">,
  index: number,
  roles: Iterable<Role>,
  skip: (worker: number) => boolean = () => false,
): { bytes: number; runBytes: number } {
  const all = variantsAt(manifest, index);
  return distinctBytes(workersFor(manifest, roles).map((i) => (skip(i) ? undefined : all[i])));
}
