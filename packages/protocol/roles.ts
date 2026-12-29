// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A package's workers by role (docs/plan.md D113; docs/protocol.md §3.1 `serves`): which
 * workers a role needs, and what a reader downloads for it. One module for the build (the
 * index's `variants[].roles`) and the host (Run's size label, the engine's fetch), so both
 * count the same: a file two workers list is stored once under `blobs/<hash>` and counts once.
 * Also what the workers declare beside their files, read the same way by the page and the kit:
 * the variants at an index, what they lack, and the features a worker uses wherever it runs.
 */
import type { FileEntry, Manifest, Variant, WorkerDecl } from "./manifest.ts";

/** What a worker does for the page: `outputs` runs Run and the other outputs, `lsp` answers the editor. */
export type Role = "outputs" | "lsp";

/** Every role, in the order a start names them. */
export const ROLES: readonly Role[] = Object.freeze(["outputs", "lsp"] as const);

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

/** How many variants the package offers (the most of any worker; one, for a package of remote workers only). */
export function variantCount(manifest: Pick<Manifest, "workers">): number {
  return Math.max(1, ...manifest.workers.map((w) => w.variants.length));
}

/**
 * The package steps: a worker steps, says what it checks or gives a tag's detail, in a variant or
 * on the remote (D95, D160). The `steps` feature loads for it, and the step controls are there.
 */
export function stepsIn(manifest: Pick<Manifest, "workers">): boolean {
  return manifest.workers.some((w) =>
    declaredFeatures(w).some((f) => f === "steps" || f === "checking" || f === "inspect"),
  );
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

/** Whether the variants at `index` need an isolated frame, together (`requires: ["threads"]`, D160). */
export const threadsAt = (manifest: Pick<Manifest, "workers">, index: number): boolean =>
  // Its own key only: a page may have a `requires` on `Object.prototype`.
  variantsAt(manifest, index).some(
    (v) => v && Object.hasOwn(v, "requires") && v.requires?.includes("threads") === true,
  );

/** Whether the package runs nowhere without an isolated frame. */
export const needsThreads = (manifest: Pick<Manifest, "workers">): boolean =>
  Array.from({ length: variantCount(manifest) }, (_, index) => threadsAt(manifest, index)).every(
    Boolean,
  );

/**
 * The features a worker declares wherever it runs (D84, D160): each variant's `features` and its
 * remote's, each once. What a page loads before the first start and what the kit checks read
 * this, so that a worker that runs only on a remote is served as a variant is.
 */
export function declaredFeatures(worker: Pick<WorkerDecl, "variants" | "remote">): string[] {
  return [
    ...new Set([
      ...worker.variants.flatMap((v) => v.features ?? []),
      ...(worker.remote?.features ?? []),
    ]),
  ];
}

/** What the variants at `index` lack, in the package's words (`lacks`, D160): each word once. */
export function lacksAt(manifest: Pick<Manifest, "workers">, index: number): string[] {
  return [...new Set(variantsAt(manifest, index).flatMap((v) => v?.lacks ?? []))];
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
