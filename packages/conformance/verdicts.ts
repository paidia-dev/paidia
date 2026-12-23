/** The verdicts a package answered a page's tests with, for the harnesses that judge them (docs/plan.md D60, D193). */
import { applyItems, type Item } from "../protocol/index.ts";

export interface Verdict {
  name: string;
  ok: boolean;
  message?: string;
}

export const verdictsOf = (items: Item[]): Verdict[] =>
  applyItems([], items)
    .filter((i) => i.kind === "application/vnd.playground.verdicts+json")
    .flatMap((i) => i.data as Verdict[]);
