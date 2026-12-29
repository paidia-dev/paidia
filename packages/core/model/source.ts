/**
 * What one playground asks of another that it builds on or reads a file of (docs/plan.md D115, D117, D262):
 * nothing here can be reached from outside the core.
 */
import type { DocumentRules } from "../../data/prefix.ts";
import type { CorePort } from "./core-port.ts";

/** What a model answers there. */
interface Source {
  /**
   * When its composed text last changed (`performance.now()`): a press admits the text it saw, so
   * whoever takes the text over reads how old it is (D115).
   */
  since(): number;
  /**
   * Whether no `configure({ sources })` of the site lists its package. The answer is no until the package is
   * loaded: until then none of its words, such as an example's code, can be in the program.
   */
  foreignPackage(): boolean;
  /** How its language joins the parts of a program; none before its package is loaded. */
  rules(): DocumentRules | undefined;
  /**
   * Whether a run of the program as it is gives that output, now or once it comes to it: none that is ending. `any`:
   * of an older program too.
   */
  runs(output: string, any?: boolean): boolean;
  /** `CorePort.runFor` of that model. */
  readonly runFor: CorePort["runFor"];
}

const sources = new WeakMap<object, Source>();

/** Records what `model` answers. */
export function trackSource(model: object, its: Source): void {
  sources.set(model, its);
}

/** What `model` answers; none for an object that is no model of the core. */
export const sourceOf = (model: object): Source | undefined => sources.get(model);

/** The time a model's text last changed; 0 for an object that keeps none. */
export const textSince = (model: object): number => sourceOf(model)?.since() ?? 0;
