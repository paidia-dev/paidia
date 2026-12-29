/**
 * What a cell asks of the models it builds on (docs/plan.md D115, D117), beside what they say themselves: when the
 * composed text last changed (`performance.now()`), as a press admits the text it saw, and whether the package is a
 * foreign one, which no `configure({ sources })` of the site lists.
 */
interface Asked {
  since(): number;
  /**
   * The answer is no until the package is loaded: until then none of its words, such as an example's code, can be in the
   * program.
   */
  foreignPackage(): boolean;
}

const models = new WeakMap<object, Asked>();

/** Records what a model answers. */
export function trackSince(model: object, its: Asked): void {
  models.set(model, its);
}

/** The time a model's text last changed; 0 for an object that keeps none. */
export function textSince(model: object): number {
  return models.get(model)?.since() ?? 0;
}

/** Whether a model runs a foreign package; false for an object that is no model of the core. */
export function inForeignPackage(model: object): boolean {
  return models.get(model)?.foreignPackage() ?? false;
}
