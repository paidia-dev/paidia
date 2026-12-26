/**
 * A press of a built-in control that failed for a reason of the framework's own (docs/plan.md D247), not
 * one that an output or the playground's state tells. The reader reads that it did not work until the next
 * press, and the console has the error.
 */
import type { Model } from "../facade.ts";

const failed = new WeakSet<Model>();

/** Whether the last press on the playground failed so. */
export const failedPress = (pg: Model): boolean => failed.has(pg);

/** A press began (`false`) or failed; whether that is news. */
export function pressWent(pg: Model, wrong: boolean): boolean {
  if (failed.has(pg) === wrong) return false;
  if (wrong) failed.add(pg);
  else failed.delete(pg);
  return true;
}
