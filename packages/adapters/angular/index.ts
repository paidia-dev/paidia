// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/angular` (docs/plan.md D89): Angular uses the elements as they are
 * (`CUSTOM_ELEMENTS_SCHEMA`, `[prop]` and `(event)`), so there is no component
 * to print; this is the types of the elements and signals over the model.
 * Plain TypeScript over `signal` and `effect`, compiled by `tsc`: no Angular
 * compiler runs in the package. Angular 20 and later, zoneless or not.
 *
 *   state = playgroundSignal(this.pg, (s) => s.phase);   // Signal<Phase | undefined>
 *
 * Generated standalone directives for template type checking are not built.
 */
import {
  type ElementRef,
  effect,
  isSignal,
  type Signal,
  signal,
  type WritableSignal,
} from "@angular/core";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "../../element/generated/elements.ts";

// The elements' interfaces, and the maps of their events: `event as PaidiaPlaygroundEventMap["playground-change"]`
// types an event handler in a template (Angular types an element's events as `Event`).
export type {
  PaidiaItemsElement,
  PaidiaItemsEventMap,
  PaidiaOutputElement,
  PaidiaOutputEventMap,
  PaidiaPlaygroundElement,
  PaidiaPlaygroundEventMap,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "../../element/generated/elements.ts";

/** What names a playground: its model, its element, or a view child's `ElementRef`. */
export type PlaygroundSource =
  | PlaygroundModel
  | PaidiaPlaygroundElement
  | ElementRef<PaidiaPlaygroundElement>
  | null
  | undefined;

let defined: Promise<unknown> | undefined;

/**
 * Loads the elements' definition, in the browser only: call it from
 * `afterNextRender` or a browser-only module, never while rendering on a
 * server (the definition extends `HTMLElement`). Resolves when they are
 * defined.
 */
export function defineElements(): Promise<void> {
  if (typeof customElements === "undefined") return Promise.resolve();
  defined ??= import("paidia/element/define");
  return defined.then(() => undefined);
}

const isElement = (value: object): value is PaidiaPlaygroundElement => "localName" in value;
const isRef = (value: object): value is ElementRef<PaidiaPlaygroundElement> =>
  "nativeElement" in value;

/**
 * The model of a playground as a signal: `source` is read in an effect (it may
 * read signals, such as `viewChild()`), and may give the model, the element or
 * an `ElementRef` of it. For an element, the signal is `undefined` until the
 * element is defined and has made its model, and on the server. Call in an
 * injection context.
 */
export function elementPlayground(
  source: () => PlaygroundSource,
): Signal<PlaygroundModel | undefined> {
  const model: WritableSignal<PlaygroundModel | undefined> = signal(undefined);
  effect((onCleanup) => {
    const value = source();
    if (!value) {
      model.set(undefined);
      return;
    }
    const target = isRef(value) ? value.nativeElement : value;
    if (!isElement(target)) {
      model.set(target);
      return;
    }
    // On a server there is no registry and no element to wait for.
    if (typeof customElements === "undefined") return;
    let current = true;
    onCleanup(() => {
      current = false;
    });
    // The element may not be defined yet: its `ready` is there once it is.
    void customElements
      .whenDefined(target.localName)
      .then(() => target.ready)
      .then(() => {
        if (current) model.set(target.playground as PlaygroundModel | undefined);
      });
  });
  return model.asReadonly();
}

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that
 * part does not change), as a signal; `undefined` while there is no model.
 * `playground` is a model, a signal of one, or a function (as `elementPlayground`
 * takes). Call in an injection context: the subscription ends with it.
 */
export function playgroundSignal(
  playground: Signal<PlaygroundModel | undefined> | (() => PlaygroundSource) | PlaygroundModel,
): Signal<PlaygroundSnapshot | undefined>;
export function playgroundSignal<T>(
  playground: Signal<PlaygroundModel | undefined> | (() => PlaygroundSource) | PlaygroundModel,
  pick: (snapshot: PlaygroundSnapshot) => T,
): Signal<T | undefined>;
export function playgroundSignal<T>(
  playground: Signal<PlaygroundModel | undefined> | (() => PlaygroundSource) | PlaygroundModel,
  pick?: (snapshot: PlaygroundSnapshot) => T,
): Signal<T | PlaygroundSnapshot | undefined> {
  const source: () => PlaygroundSource =
    typeof playground === "function" || isSignal(playground)
      ? (playground as () => PlaygroundSource)
      : () => playground;
  const model = elementPlayground(source);
  const state: WritableSignal<T | PlaygroundSnapshot | undefined> = signal(undefined);
  effect((onCleanup) => {
    const current = model();
    if (!current) {
      state.set(undefined);
      return;
    }
    const selection = current.select((s) => (pick ? pick(s) : s));
    state.set(selection.get());
    onCleanup(selection.subscribe(() => state.set(selection.get())));
  });
  return state.asReadonly();
}
