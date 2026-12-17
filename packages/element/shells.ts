/**
 * The four elements as shells, defined by `define.ts` and exported by
 * `index.ts` without being defined (docs/plan.md D69). Each loads its
 * implementation chunk when its `load` attribute says (`shell.ts`, D110).
 * Each class is typed as a constructor of its element's interface, so a
 * subclass under a page's own tag name has the typed members.
 */
import type {
  PaidiaControlElement,
  PaidiaItemsElement,
  PaidiaOutputElement,
  PaidiaPlaygroundElement,
} from "./generated/elements.ts";
import { makeShell } from "./shell.ts";
import { paidiaControl, paidiaItems, paidiaOutput, paidiaPlayground } from "./specs.ts";

/** An element's class: `new` makes the element; the static members are the platform's. */
export interface ElementClass<E extends HTMLElement> {
  new (): E;
  readonly prototype: E;
  /** The attributes whose changes the element hears. */
  readonly observedAttributes: readonly string[];
  /** Whether the element takes part in a form (`<paidia-playground>` only). */
  readonly formAssociated: boolean;
}

export const PaidiaPlayground = makeShell(
  paidiaPlayground,
) as unknown as ElementClass<PaidiaPlaygroundElement>;
export const PaidiaOutput = makeShell(paidiaOutput) as unknown as ElementClass<PaidiaOutputElement>;
export const PaidiaItems = makeShell(paidiaItems) as unknown as ElementClass<PaidiaItemsElement>;
export const PaidiaControl = makeShell(
  paidiaControl,
) as unknown as ElementClass<PaidiaControlElement>;
