/**
 * How the view elements find their playground (docs/plan.md D69): by the
 * `playground` property (a `<paidia-playground>` or a model; it wins) or by
 * `for`, an id in the view's own root. A `<paidia-playground>` announces its
 * model when it makes or drops one, and every view re-binds.
 */
import type { Playground } from "../core/playground.ts";
import { wake } from "./shell.ts";

const models = new WeakMap<Element, Playground>();
const views = new Set<() => void>();

/** A `<paidia-playground>` made, replaced or dropped its model. */
export function announce(element: Element, model: Playground | undefined): void {
  if (model) models.set(element, model);
  else models.delete(element);
  for (const rebind of [...views]) rebind();
}

/** The model of a `<paidia-playground>`, once it has one. */
export function modelOf(element: Element): Playground | undefined {
  return models.get(element);
}

/** A view wants to hear when models come and go; returns what stops it. */
export function watchModels(rebind: () => void): () => void {
  views.add(rebind);
  return () => views.delete(rebind);
}

/** Whether a value is a playground model. */
export function isModel(value: unknown): value is Playground {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Playground).subscribe === "function" &&
    typeof (value as Playground).run === "function"
  );
}

/**
 * The model a view shows: its `playground` value (a model, or an element
 * whose model is looked up), else the element `for` names in the view's root.
 */
export function resolveTarget(
  view: HTMLElement,
  explicit: unknown,
  forId: string | null,
): Playground | undefined {
  if (isModel(explicit)) return explicit;
  if (explicit instanceof Element) {
    // A view shown loads the playground it shows (D110).
    if (!models.has(explicit)) wake(explicit);
    return models.get(explicit);
  }
  if (explicit !== undefined && explicit !== null) return undefined;
  const root = view.getRootNode();
  if (!forId || !(root instanceof Document || root instanceof ShadowRoot)) return undefined;
  const target = root.getElementById(forId);
  return target ? models.get(target) : undefined;
}
