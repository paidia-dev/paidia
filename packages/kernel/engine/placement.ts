/**
 * Where each of an engine's workers runs and which variant it runs (docs/plan.md D8, D93, D113,
 * D125, D160): what Run says before a press, its download size, and where a start places each
 * worker. Each function takes the manifest and what it reads beside it, so that the page answers
 * these before the engine's code is loaded (D141); what only a start judges is in `./judge.ts`.
 *
 * - **Variant.** The first index whose requirements hold (`./requirements.ts`) and whose probes all
 *   pass, for every worker (a worker with fewer variants keeps its last). If no variant's probes
 *   pass, the last whose requirements hold is tried. If a worker turns out unavailable while
 *   starting, the next index, for the rest of the page. Each better index the choice passes over
 *   is reported with why (`Choice.skipped`). The site may leave variants out (`allowedBy`): those
 *   are passed over first, so the option never makes a variant run whose requirements do not hold.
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
  type Probe,
  ROLES,
  type Role,
  roleBytes,
  variantCount,
  variantsAt,
  workersFor,
} from "../../protocol/index.ts";
import { hasWebAssembly, missingProbes } from "../probes.ts";
import type { Ahead } from "./ahead.ts";
import {
  type Allowed,
  REQUIREMENT_ROWS,
  type RequirementFacts,
  type RequirementRow,
  type RequirementRows,
  requiresAt,
  type Verdict,
} from "./requirements.ts";

/** Which of these probes fail here. */
export type Missing = (probes: readonly string[]) => readonly string[];

/** The probes this browser's WebAssembly fails. */
export const missingHere: Missing = (probes) => missingProbes(probes as Probe[]);

/** What rules a variant out here, as judged so far. */
export interface Unmet {
  /** Why a requirement does not hold (`./requirements.ts`). */
  requirement(need: string): Verdict;
  /** Which variants may run; absent: all of them. */
  readonly variants?: Allowed | undefined;
  /** This browser has WebAssembly turned off, or none. */
  readonly noWebAssembly?: boolean;
}

/** Whether the variant at `index` is left in. */
export const lets = (index: number, allowed: Allowed | undefined): boolean =>
  allowed === undefined || allowed.indices.includes(index);

/** Why a variant that names a word of a later version never runs here (D209). */
export const UNKNOWN_REQUIREMENT = "this version of Paidia does not know it";

/** The row that judges `need`: only the table's own, never one a word reaches through the prototype. */
export const rowOf = (rows: RequirementRows, need: string): RequirementRow | undefined =>
  Object.hasOwn(rows, need) ? rows[need as keyof RequirementRows] : undefined;

/** The requirements judged on what the page knows (each row's `known`); an unknown word is unmet. */
export const knownUnmet = (
  facts: RequirementFacts,
  rows: RequirementRows = REQUIREMENT_ROWS,
): Unmet => ({
  requirement: (need) => {
    const row = rowOf(rows, need);
    return row ? row.known(facts) : UNKNOWN_REQUIREMENT;
  },
  variants: facts.variants,
  noWebAssembly: !hasWebAssembly(),
});

/** Whether a worker that runs the code is WebAssembly in the variant at `index`; of a package that runs none, any worker. */
export function runsWasm(manifest: Manifest, index: number): boolean {
  const running = workersFor(manifest, ["outputs"]);
  return variantsAt(manifest, index).some(
    (variant, i) => variant?.runtime === "wasm" && (running.length === 0 || running.includes(i)),
  );
}

/** Whether `skipped` was passed over for want of WebAssembly: not where the site leaves it out or a requirement is unmet. */
export const wantsWasm = (manifest: Manifest, skipped: SkippedVariant): boolean =>
  (skipped.kind === "missing" || (skipped.kind === "unmet" && skipped.requires.length === 0)) &&
  runsWasm(manifest, skipped.index);

/** The variant chosen, and each better one passed over with why (D160). */
export interface Choice {
  /** The index to run; `undefined` when every index from the first asked needs what is unmet here. */
  readonly index: number | undefined;
  /** The indices before `index` (all of them, when there is none) that were passed over, in order. */
  readonly skipped: readonly SkippedVariant[];
}

/**
 * The first index from `from` that the site lets run, whose requirements hold and whose probes all
 * pass. When no probes pass, the last whose requirements hold (it may still start: D8); when no
 * requirements hold, or the site lets none run, none. Without WebAssembly one that runs the code in it
 * cannot start, probes or not (D247): the start, `preload` and the size that Run names all ask here.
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
    const here = variantsAt(manifest, index).filter((v) => v !== undefined);
    if (!lets(index, unmet.variants)) {
      skipped.push({ index, kind: "excluded" });
      continue;
    }
    const requires = requiresAt(manifest, index).filter(
      (need) => unmet.requirement(need) !== undefined,
    );
    if (requires.length > 0) {
      const reason = requires.map((need) => `${need}: ${unmet.requirement(need)}`).join("; ");
      skipped.push({ index, kind: "unmet", requires, reason });
      continue;
    }
    const probes = missing(here.flatMap((v) => v.probes ?? []));
    const dead = unmet.noWebAssembly === true && runsWasm(manifest, index);
    if (probes.length === 0 && !dead) return { index, skipped };
    skipped.push(
      probes.length > 0
        ? { index, kind: "missing", probes: [...probes] as Probe[] }
        : { index, kind: "unmet", requires: [], reason: "WebAssembly is turned off or missing" },
    );
    if (!dead) last = index;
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
 * once, and no lazy one, which comes only if a program needs it (D189). Run's label says the
 * `outputs` role's, or both when the editor has a server. With no
 * variant that runs here, nothing. The files of a worker that the page fetched `ahead` (D175) are
 * not counted, nor those that another worker shares with it.
 */
export function downloadOf(
  manifest: Manifest,
  index: number | undefined,
  placement: readonly boolean[],
  roles: readonly Role[],
  ahead?: Pick<Ahead, "has">,
): { variant: number; runtime: string; bytes: number } {
  const variant = index ?? variantCount(manifest) - 1;
  const variants = index === undefined ? [] : variantsAt(manifest, index);
  const wanted = workersFor(manifest, roles).filter((i) => variants[i] && !placement[i]);
  const local = wanted.flatMap((i) => variants[i] ?? []);
  const bytesOf = (some: (worker: number) => boolean) =>
    roleBytes(manifest, variant, roles, (i) => !wanted.includes(i) || !some(i)).runBytes;
  return {
    variant,
    runtime: local.length === 0 ? "remote" : local.map((v) => v.runtime).join("+"),
    bytes: bytesOf(() => true) - bytesOf((i) => ahead?.has(variant, [i]) === true),
  };
}
