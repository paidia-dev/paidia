/**
 * Where each of an engine's workers runs and which variant it runs (docs/plan.md D8, D93, D113,
 * D125, D160): what Run says before a press, its download size, and where a start places each
 * worker. Each function takes the manifest and what it reads beside it, so that the page answers
 * these before the engine's code is loaded (D141).
 *
 * - **Variant.** The first index whose requirements hold (`./requirements.ts`) and whose probes all
 *   pass, for every worker (a worker with fewer variants keeps its last). If no variant's probes
 *   pass, the last whose requirements hold is tried. If a worker turns out unavailable while
 *   starting, the next index, for the rest of the page. Each better index the choice passes over
 *   is reported with why (`Choice.skipped`).
 * - **Placement.** In the sandbox, or on the site's remote:
 *   - one with no variant runs only on the remote, and fails alone if it refuses;
 *   - with `prefer: "remote"` every worker tries it first, and a browser variant takes over if
 *     the remote refuses;
 *   - with `prefer: "local"` a package no browser variant runs on is offered the remote at the next
 *     start; one whose every variant needs what this page lacks is offered it at once.
 *
 * A worker goes to the remote only when `allowed()` says the reader (or the site) consented: the
 * start asks (`startWorkers`, `./workers.ts`).
 */

import type { Fallback, SkippedVariant } from "../../data/snapshot.ts";
import {
  type Manifest,
  type PlaygroundError,
  type Probe,
  ROLES,
  type Role,
  roleBytes,
  type Variant,
  variantCount,
  variantsAt,
  workersFor,
} from "../../protocol/index.ts";
import { missingProbes } from "../probes.ts";
import {
  REQUIREMENT_ROWS,
  type RequirementFacts,
  type RequirementRow,
  type RequirementRows,
  type Verdict,
} from "./requirements.ts";

/** Which of these probes fail here. */
export type Missing = (probes: readonly string[]) => readonly string[];

/** The probes this browser's WebAssembly fails. */
export const missingHere: Missing = (probes) => missingProbes(probes as Probe[]);

/** Why a requirement does not hold here, as judged so far (`./requirements.ts`). */
export type Unmet = (need: string) => Verdict;

/** Why a word a later version may add never holds on this host (D160). */
export const UNKNOWN_REQUIREMENT = "this host does not know the requirement";

/** The row that judges `need`: only the table's own, never one a word reaches through the prototype. */
const rowOf = (rows: RequirementRows, need: string): RequirementRow | undefined =>
  Object.hasOwn(rows, need) ? rows[need as keyof RequirementRows] : undefined;

/** The requirements judged on what the page knows (each row's `known`); an unknown word is unmet. */
export const knownUnmet =
  (facts: RequirementFacts, rows: RequirementRows = REQUIREMENT_ROWS): Unmet =>
  (need) => {
    const row = rowOf(rows, need);
    return row ? row.known(facts) : UNKNOWN_REQUIREMENT;
  };

/**
 * Detects, once, each requirement a variant of the package names and `known` lets hold (each
 * row's `detect`, D160): at the engine's first start. A detection that throws is unmet with its
 * error. The result judges by `known` first, then by what was detected.
 */
export async function detectUnmet(
  manifest: Manifest,
  facts: RequirementFacts,
  rows: RequirementRows = REQUIREMENT_ROWS,
): Promise<Unmet> {
  const named = new Set(
    manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.requires ?? [])),
  );
  const known = knownUnmet(facts, rows);
  const detected = new Map<string, Verdict>();
  await Promise.all(
    [...named].map(async (need) => {
      const detect = rowOf(rows, need)?.detect;
      if (known(need) !== undefined || !detect) return;
      const verdict = await detect(facts).catch(
        (error: unknown) =>
          `its detection failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      detected.set(need, verdict);
    }),
  );
  return (need) => known(need) ?? detected.get(need);
}

/** Whether these variants run in an isolated frame: one requires what only such a frame gives (D160). */
export const runsIsolated = (
  variants: readonly Variant[],
  rows: RequirementRows = REQUIREMENT_ROWS,
): boolean =>
  variants.some((v) => v.requires?.some((need) => rowOf(rows, need)?.isolated === true));

/** What the variants at `index` require, together: each worker's, or its last's. */
export function requiresAt(manifest: Manifest, index: number): string[] {
  return [...new Set(variantsAt(manifest, index).flatMap((v) => v?.requires ?? []))];
}

/** The variant chosen, and each better one passed over with why (D160). */
export interface Choice {
  /** The index to run; `undefined` when every index from the first asked needs what is unmet here. */
  readonly index: number | undefined;
  /** The indices before `index` (all of them, when there is none) that were passed over, in order. */
  readonly skipped: readonly SkippedVariant[];
}

/**
 * The first index from `from` whose requirements hold and whose probes all pass. When no probes
 * pass, the last whose requirements hold (it may still start: D8); when no requirements hold,
 * none.
 */
export function chooseVariant(
  manifest: Manifest,
  from: number,
  missing: Missing,
  unmet: Unmet,
): Choice {
  const skipped: SkippedVariant[] = [];
  let last: number | undefined;
  for (let index = from; index < variantCount(manifest); index++) {
    const requires = requiresAt(manifest, index).filter((need) => unmet(need) !== undefined);
    if (requires.length > 0) {
      const reason = requires.map((need) => `${need}: ${unmet(need)}`).join("; ");
      skipped.push({ index, kind: "unmet", requires, reason });
      continue;
    }
    const probes = missing(variantsAt(manifest, index).flatMap((v) => v?.probes ?? []));
    if (probes.length === 0) return { index, skipped };
    skipped.push({ index, kind: "missing", probes: [...probes] as Probe[] });
    last = index;
  }
  if (last === undefined) return { index: undefined, skipped };
  return { index: last, skipped: skipped.filter((s) => s.index < (last as number)) };
}

/** Why the first variant is not the one chosen (D69): the first index's entry of `skipped`. */
export function fallbackOf(choice: Choice): Fallback | undefined {
  const first = choice.skipped[0];
  if (first?.index !== 0) return undefined;
  const { index: _, ...fallback } = first;
  return fallback;
}

/** What of the site's remote placement reads: the roles it takes (D125) and whether it comes first. */
export interface Placing {
  readonly roles?: readonly Role[] | undefined;
  readonly prefer: "local" | "remote";
}

/** Which workers go to the remote, which of them it refused, and how requirements are judged. */
export class PlacementState {
  /**
   * Why a requirement does not hold: by what the page knows, and from the first start on also by
   * what that start detected (D160). Never judged again for this engine.
   */
  unmet!: Unmet;
  /** The first start detected the requirements. */
  detected = false;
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

/**
 * Before any start: where each worker goes, the variant, and why it is not the first (D69, D160).
 * A package none of whose variants can run here goes to the site's remote, for each worker it
 * takes, as a variant would: still only with the reader's consent.
 */
export function firstPlacement(
  manifest: Manifest,
  remote: Placing | undefined,
  missing: Missing,
  unmet: Unmet,
): { away: boolean[]; choice: Choice; variant: number; fallbackInfo: Fallback | undefined } {
  const choice = chooseVariant(manifest, 0, missing, unmet);
  const taken = takenByRemote(manifest, remote);
  const away =
    choice.index === undefined && remote
      ? taken
      : taken.map((t) => t && remote?.prefer === "remote");
  return {
    away,
    choice,
    variant: choice.index ?? variantCount(manifest) - 1,
    fallbackInfo: fallbackOf(choice),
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
