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
 * - `isolated`: the variant runs in a frame whose workers share memory (`Isolation`), never in the
 *   default's; the launch asks for one.
 *
 * What both judge on is made in one place, `requirementFacts`.
 *
 * Eager: the page answers what Run downloads before the engine's code is loaded (D141).
 */

import type { Requirement } from "../../protocol/index.ts";

/** Why a requirement does not hold here, in a developer's words; `undefined` while it may. */
export type Verdict = string | undefined;

/** How an engine gets a frame whose workers share memory (D160): the registry's to give, never to foreign code. */
export interface Isolation {
  /** Why the page's settings let it have none; `undefined` while it may have one. */
  refused(): Verdict;
  /** Opens one, has two workers in it share memory, and closes it: why that failed, or `undefined`. */
  probe(): Promise<Verdict>;
}

/** What a requirement is judged on. */
export interface RequirementFacts {
  /** The engine runs foreign code, at the default sandbox whatever the page lowers (D105). */
  readonly foreign: boolean;
  /** Absent where no frame may be isolated: for foreign code, and where no page opens the frames. */
  readonly isolation?: Isolation | undefined;
}

/** The facts of an engine, from its options: the one place that makes them. */
export const requirementFacts = (options: {
  readonly foreign?: boolean | undefined;
  readonly isolation?: Isolation | undefined;
}): RequirementFacts => {
  const foreign = options.foreign === true;
  return { foreign, isolation: foreign ? undefined : options.isolation };
};

/** How one requirement is judged. */
export interface RequirementRow {
  readonly known: (facts: RequirementFacts) => Verdict;
  readonly detect?: (facts: RequirementFacts) => Promise<Verdict>;
  readonly isolated?: true;
}

export type RequirementRows = { readonly [R in Requirement]: RequirementRow };

export const REQUIREMENT_ROWS: RequirementRows = /* @__PURE__ */ Object.freeze({
  threads: /* @__PURE__ */ Object.freeze({
    known: ({ foreign, isolation }: RequirementFacts): Verdict =>
      foreign
        ? "foreign code runs in the default frame, which is never cross-origin isolated"
        : isolation
          ? isolation.refused()
          : "no frame this engine opens is cross-origin isolated",
    detect: async ({ isolation }: RequirementFacts): Promise<Verdict> => isolation?.probe(),
    isolated: true,
  }),
});
