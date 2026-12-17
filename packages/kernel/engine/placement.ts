/**
 * Where each of an engine's workers runs and which variant it runs (docs/plan.md D8, D93, D113,
 * D125): what Run says before a press, its download size, and where a start places each worker.
 * Each function takes the manifest and what it reads beside it, so that the page answers these
 * before the engine's code is loaded (D141).
 *
 * - **Variant.** The first index whose probes all pass, for every worker (a worker with fewer
 *   variants keeps its last). If a worker turns out unavailable while starting, the next index,
 *   for the rest of the page.
 * - **Placement.** In the sandbox, or on the site's remote:
 *   - one with no variant runs only on the remote, and fails alone if it refuses;
 *   - with `prefer: "remote"` every worker tries it first, and a browser variant takes over if
 *     the remote refuses;
 *   - with `prefer: "local"` a package no browser variant runs on is offered the remote at the next
 *     start.
 *
 * A worker goes to the remote only when `allowed()` says the reader (or the site) consented: the
 * start asks (`startWorkers`, `./workers.ts`).
 */

import type { Fallback } from "../../data/snapshot.ts";
import {
  type Manifest,
  type PlaygroundError,
  type Probe,
  ROLES,
  type Role,
  roleBytes,
  variantsAt,
  workersFor,
} from "../../protocol/index.ts";
import { missingProbes } from "../probes.ts";

/** Which of these probes fail here. */
export type Missing = (probes: readonly string[]) => readonly string[];

/** The probes this browser's WebAssembly fails. */
export const missingHere: Missing = (probes) => missingProbes(probes as Probe[]);

/** What of the site's remote placement reads: the roles it takes (D125) and whether it comes first. */
export interface Placing {
  readonly roles?: readonly Role[] | undefined;
  readonly prefer: "local" | "remote";
}

/** Which workers go to the remote, and which of them it refused. */
export class PlacementState {
  /**
   * Which workers (by index in the manifest) go to the remote though they have a browser variant:
   * with `prefer: "remote"`, and once no browser variant runs here, every one whose roles the
   * remote takes (D125). A refusal clears only the workers of the start it ended.
   */
  away!: boolean[];
  /** Why each worker that runs only on the remote was refused there, until it runs. */
  readonly refusals = new Map<number, PlaygroundError>();
}

/**
 * Whether the remote takes each worker's roles (D125), in the manifest's order. A worker that
 * also serves a role it does not take stays: that role would leave too.
 */
export function takenByRemote(manifest: Manifest, remote: Placing | undefined): boolean[] {
  const { roles = ROLES } = remote ?? {};
  return manifest.workers.map((w) => w.serves.every((r) => roles.includes(r)));
}

/**
 * Where each worker runs now, in the manifest's order: `true` on the remote. A worker with no
 * variant always does; the others do while they are `away`.
 */
export function placementOf(manifest: Manifest, away: readonly boolean[]): boolean[] {
  return manifest.workers.map((w, i) => w.variants.length === 0 || away[i] === true);
}

/** The ids of the workers that run on the remote now, or would at the next start. */
export function remoteWorkers(manifest: Manifest, away: readonly boolean[]): string[] {
  const placement = placementOf(manifest, away);
  return manifest.workers.filter((_, i) => placement[i]).map((w) => w.id);
}

/** How many variants the package offers (the most of any worker; one, for a package of remote workers only). */
export function variantCount(manifest: Manifest): number {
  return Math.max(1, ...manifest.workers.map((w) => w.variants.length));
}

/** The first index from `from` whose probes all pass; the last if none does. */
export function chooseVariant(manifest: Manifest, from: number, missing: Missing): number {
  for (let i = from; i < variantCount(manifest); i++) {
    const probes = variantsAt(manifest, i).flatMap((v) => v?.probes ?? []);
    if (missing(probes).length === 0) return i;
  }
  return variantCount(manifest) - 1;
}

/** Before any start: where each worker goes, the variant, and why it is not the first (D69). */
export function firstPlacement(
  manifest: Manifest,
  remote: Placing | undefined,
  missing: Missing,
): { away: boolean[]; variant: number; fallbackInfo: Fallback | undefined } {
  const away = takenByRemote(manifest, remote).map((taken) => taken && remote?.prefer === "remote");
  const variant = chooseVariant(manifest, 0, missing);
  const lacking =
    variant > 0 ? missing(variantsAt(manifest, 0).flatMap((v) => v?.probes ?? [])) : [];
  return {
    away,
    variant,
    fallbackInfo:
      lacking.length > 0 ? { kind: "missing", probes: [...lacking] as Probe[] } : undefined,
  };
}

/**
 * What the reader downloads for `roles` (D113): the workers that run here only, each file counted
 * once. Run's label says the `outputs` role's, or both when the editor has a server.
 */
export function downloadOf(
  manifest: Manifest,
  variant: number,
  placement: readonly boolean[],
  roles: readonly Role[],
): { variant: number; runtime: string; bytes: number } {
  const variants = variantsAt(manifest, variant);
  const local = workersFor(manifest, roles).flatMap((i) => {
    const v = variants[i];
    return v !== undefined && !placement[i] ? [v] : [];
  });
  return {
    variant,
    runtime: local.length === 0 ? "remote" : local.map((v) => v.runtime).join("+"),
    bytes: roleBytes(manifest, variant, roles, (i) => placement[i] === true).bytes,
  };
}
