/**
 * The wait of a press for the package (docs/plan.md D247), for a control that has to know the package's
 * outputs before it can say what to run (Check): as a run waits, so the toolbar says what it waits for,
 * Stop ends it, and a package that did not come is asked for again.
 */
import type { Model } from "../facade.ts";

const waits = new WeakMap<object, () => Promise<boolean>>();

/** Records how `model` waits. */
export function trackWait(model: object, wait: () => Promise<boolean>): void {
  waits.set(model, wait);
}

/** Resolves once the package is there: `false` where Stop ended the wait. Rejects where it does not come. */
export async function packageCame(model: Model): Promise<boolean> {
  const wait = waits.get(model);
  if (wait) return wait();
  await model.ready;
  return true;
}
