/** The verdicts a package answered a page's tests with, for the harnesses that judge them (docs/plan.md D60, D193). */
import { applyItems, type Item, type KindData } from "../protocol/index.ts";

export type Verdict = KindData<"application/vnd.playground.verdicts+json">[number];

export const verdictsOf = (items: Item[]): Verdict[] =>
  applyItems([], items)
    .filter((i) => i.kind === "application/vnd.playground.verdicts+json")
    .flatMap((i) => i.data as Verdict[]);
