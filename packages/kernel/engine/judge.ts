/**
 * What an engine judges once it starts (docs/plan.md D160): which requirements hold, detected; which
 * frame the variant runs in; and, for an error, why each variant was passed over. What the page
 * answers before a press is in `./placement.ts`: only the engine's code imports this module, so a
 * page that runs nothing downloads none of it (D141).
 */

import type { SkippedVariant } from "../../data/snapshot.ts";
import {
  type Manifest,
  type PlaygroundError,
  type Policy,
  type Variant,
  variantCount,
  variantsAt,
} from "../../protocol/index.ts";
import { knownUnmet, lets, rowOf, UNKNOWN_REQUIREMENT, type Unmet } from "./placement.ts";
import {
  REQUIREMENT_ROWS,
  type RequirementFacts,
  type RequirementRows,
  requiresAt,
  requiresOf,
  type Verdict,
} from "./requirements.ts";

/** Which workers go to the remote, which of them it refused, and how requirements are judged. */
export class PlacementState {
  /**
   * Why a requirement does not hold: by what the page knows, and from the first start on also by
   * what that start detected (D160). Never judged again for this engine.
   */
  unmet!: Unmet;
  /** The first start detected the requirements. */
  detected = false;
  /** Before the first start: no variant can run here (after it, `FilesState.noVariant` says so). */
  none = false;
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
 * Detects, once, each requirement a variant that may run names and `known` lets hold (each
 * row's `detect`, D160): at the engine's first start. A detection that throws is unmet with its
 * error. The result judges by `known` first, then by what was detected.
 */
export async function detectUnmet(
  manifest: Manifest,
  facts: RequirementFacts,
  rows: RequirementRows = REQUIREMENT_ROWS,
): Promise<Unmet> {
  const named = new Set(
    Array.from({ length: variantCount(manifest) }, (_, index) => requiresAt(manifest, index))
      .filter((_, index) => lets(index, facts.variants))
      .flat(),
  );
  const known = knownUnmet(facts, rows);
  const detected = new Map<string, Verdict>();
  await Promise.all(
    [...named].map(async (need) => {
      const detect = rowOf(rows, need)?.detect;
      if (known.requirement(need) !== undefined || !detect) return;
      const verdict = await detect(facts).catch(
        (error: unknown) =>
          `its detection failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      detected.set(need, verdict);
    }),
  );
  return {
    requirement: (need) => known.requirement(need) ?? detected.get(need),
    variants: known.variants,
    noWebAssembly: known.noWebAssembly === true,
  };
}

/** Whether these variants run in an isolated frame: one requires what only such a frame gives (D160). */
export const runsIsolated = (
  variants: readonly Variant[],
  rows: RequirementRows = REQUIREMENT_ROWS,
): boolean =>
  variants.some((v) => requiresOf(v).some((need) => rowOf(rows, need)?.isolated === true));

/** The sandbox frame that an engine's workers share: its policy, and whether they share memory (D160). */
export interface FrameWanted {
  readonly policy: Policy;
  readonly isolated: boolean;
}

/**
 * The frame that the variants at `index` run in, those that run here by `placement`: the most that one of them
 * may do, `eval`, else WebAssembly, else neither. Over every worker that runs here, whichever role starts: one
 * frame serves the engine (D113). Only a variant that needs threads gets an isolated one.
 */
export function frameWanted(
  manifest: Manifest,
  index: number,
  placement: readonly boolean[],
  rows?: RequirementRows,
): FrameWanted {
  const here = variantsAt(manifest, index).filter(
    (v, i): v is Variant => v !== undefined && !placement[i],
  );
  const policy = here.some((v) => v.policy === "eval")
    ? "eval"
    : here.every((v) => v.policy === "plain")
      ? "plain"
      : "wasm";
  return { policy, isolated: runsIsolated(here, rows) };
}

/** Whether each variant passed over names a word this version does not know: a newer Paidia may run one (D209). */
export const needsNewer = (skipped: readonly SkippedVariant[], unmet: Unmet): boolean =>
  skipped.length > 0 &&
  skipped.every(
    (s) =>
      s.kind === "unmet" && s.requires.some((n) => unmet.requirement(n) === UNKNOWN_REQUIREMENT),
  );

/** Why a variant was passed over, for a developer: what is missing, or whose option left it out. */
export const reasonOf = (skipped: SkippedVariant, { variants }: Unmet): string =>
  `variant ${skipped.index}: ${
    skipped.kind === "unmet"
      ? skipped.reason
      : skipped.kind === "excluded" && variants
        ? `left out by ${variants.said}`
        : skipped.kind
  }`;
