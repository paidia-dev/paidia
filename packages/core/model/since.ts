/**
 * When each model's composed text last changed (`performance.now()`), for the cells that build
 * on it: a press admits the text it saw, so a cell reads how old the text of its dependencies is
 * (docs/plan.md D115, D117).
 */
const sinces = new WeakMap<object, () => number>();

/** Records where a model keeps its own time. */
export function trackSince(model: object, since: () => number): void {
  sinces.set(model, since);
}

/** The time a model's text last changed; 0 for an object that keeps none. */
export function textSince(model: object): number {
  return sinces.get(model)?.() ?? 0;
}
