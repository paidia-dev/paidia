/**
 * What a view of a playground could not load (docs/plan.md D247), such as the file that draws a question to the
 * reader: it is asked for again when the model asks for what it misses itself, by the same rule (`model/again.ts`).
 */
import type { Model } from "./facade.ts";

/** Asks once more, and settles once that came or failed. */
export type AskAgain = () => Promise<void>;

const takers = new WeakMap<object, (ask: AskAgain, what: string, error: unknown) => void>();

/** Records how `model` takes what a view misses. */
export function trackNotCome(
  model: object,
  take: (ask: AskAgain, what: string, error: unknown) => void,
): void {
  takers.set(model, take);
}

/** `what` did not load, for `error`: `ask` is called once, at the reader's next turn or the browser's `online`. */
export function notCome(model: Model, ask: AskAgain, what: string, error: unknown): void {
  takers.get(model)?.(ask, what, error);
}
