/**
 * How the engine judges what a variant requires (docs/plan.md D160): one row per requirement of
 * the manifest's vocabulary (`REQUIREMENTS`), so that a requirement is added as a row, never as a
 * branch of the choice (`./placement.ts`). `tsc` holds the table whole: a requirement without a
 * row, or a row for no requirement, does not compile. Each is judged by feature, never by the
 * browser's name, and never again once the engine has started: a crash restarts the same variant.
 *
 * - `known`: on what the page knows before anything loads. Its answer is also what Run's label and
 *   the placement say before a press.
 * - `detect`: once, at the engine's first start, and only where `known` let the requirement hold:
 *   a probe in the reader's browser.
 *
 * Eager: the page answers what Run downloads before the engine's code is loaded (D141).
 */

import type { Requirement } from "../../protocol/index.ts";

/** What a requirement is judged on. */
export interface RequirementFacts {
  /** The engine runs foreign code, at the default sandbox whatever the page lowers (D105). */
  readonly foreign: boolean;
}

/** Why a requirement does not hold here, in a developer's words; `undefined` while it may. */
export type Verdict = string | undefined;

/** How one requirement is judged. */
export interface RequirementRow {
  readonly known: (facts: RequirementFacts) => Verdict;
  readonly detect?: (facts: RequirementFacts) => Promise<Verdict>;
}

export type RequirementRows = { readonly [R in Requirement]: RequirementRow };

export const REQUIREMENT_ROWS: RequirementRows = /* @__PURE__ */ Object.freeze({
  threads: /* @__PURE__ */ Object.freeze({
    // Shared memory needs a cross-origin isolated frame, and no frame a page opens is one yet.
    known: ({ foreign }: RequirementFacts): Verdict =>
      foreign
        ? "foreign code runs in the default frame, which is never cross-origin isolated"
        : "no frame this page opens is cross-origin isolated",
  }),
});
