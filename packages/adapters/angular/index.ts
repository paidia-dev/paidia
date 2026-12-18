// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/angular` (docs/plan.md D89, D127): the four elements as standalone components on
 * their own selectors (`Playground`, `PlaygroundOutput`, `PlaygroundItems`,
 * `PlaygroundControl`), with signal inputs, `output()`s and `value = model<string>()`, so a
 * template needs no `CUSTOM_ELEMENTS_SCHEMA`, is type-checked and works zoneless; signals
 * over the model; and `itemView` and `controlView` (an Angular component as the view of an item
 * kind or a control, docs/plan.md D124). The components are printed from the elements' API
 * (`packages/adapters/gen`) and compiled by `ngc` in partial mode, Angular's library format.
 * Angular 22 or later; `[formField]` of a signal form needs `@angular/forms` 22 or later.
 *
 *   <paidia-playground language="python" [(value)]="code" (items)="log($event)" />
 *   <paidia-playground language="python" [formField]="form.code" />
 *
 *   state = playgroundSignal(this.pg, (s) => s.phase);   // Signal<Phase | undefined>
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
} from "@paidia/core/element";

export * from "./generated/components.ts";
export {
  type ControlViewInputs,
  controlView,
  type ItemViewInputs,
  itemView,
} from "./views.ts";

// The elements' interfaces and the maps of their events come with the components:
// `event as PaidiaPlaygroundEventMap["playground-change"]` types a handler in a template.
export type {
  PlaygroundModel,
  PlaygroundSnapshot,
  SiteItem,
  SiteItemViewHandle,
} from "@paidia/core/element";

/**
 * What `playgroundSignal` reads of a model: `select()`, typed by the model's snapshot `S`. Every
 * model has it: an element's and `createPlayground()`'s give a `PlaygroundSnapshot`,
 * `createModel()`'s the core's keys, and each feature's as optional (D117).
 */
export interface Selectable<S> {
  select<T>(pick: (snapshot: S) => T): { get(): T; subscribe(listener: () => void): () => void };
}

/**
 * What names a playground: its model, its element, or a view child's `ElementRef`. `M` is the
 * model's type: any model (`createModel()`'s too) where `playgroundSignal` takes one.
 */
export type PlaygroundSource<M extends Selectable<unknown> = PlaygroundModel> =
  | M
  | PaidiaPlaygroundElement
  | ElementRef<PaidiaPlaygroundElement>
  | null
  | undefined;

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
  return modelOf(source);
}

/** `elementPlayground` for any model: a model given is passed on, an element's is a `PlaygroundModel`. */
function modelOf<M extends Selectable<unknown>>(
  source: () => PlaygroundSource<M>,
): Signal<M | PlaygroundModel | undefined> {
  const model: WritableSignal<M | PlaygroundModel | undefined> = signal(undefined);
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
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as a signal typed by that model's snapshot; `undefined` while there is no model.
 * `playground` is any model (an element's, `createPlayground()`'s or `createModel()`'s), a signal
 * of one, or a function (as `elementPlayground` takes). Call in an injection context: the
 * subscription ends with it.
 */
export function playgroundSignal<S = PlaygroundSnapshot>(
  playground:
    | Signal<Selectable<S> | undefined>
    | (() => PlaygroundSource<Selectable<S>>)
    | Selectable<S>,
): Signal<S | undefined>;
export function playgroundSignal<T, S = PlaygroundSnapshot>(
  playground:
    | Signal<Selectable<S> | undefined>
    | (() => PlaygroundSource<Selectable<S>>)
    | Selectable<S>,
  pick: (snapshot: S) => T,
): Signal<T | undefined>;
export function playgroundSignal<T, S>(
  playground:
    | Signal<Selectable<S> | undefined>
    | (() => PlaygroundSource<Selectable<S>>)
    | Selectable<S>,
  pick?: (snapshot: S) => T,
): Signal<T | S | undefined> {
  const source: () => PlaygroundSource<Selectable<S>> =
    typeof playground === "function" || isSignal(playground)
      ? (playground as () => PlaygroundSource<Selectable<S>>)
      : () => playground;
  // Given an element, `S` is `PlaygroundSnapshot` (nothing else names it), its model's snapshot.
  const model = modelOf(source) as Signal<Selectable<S> | undefined>;
  const state: WritableSignal<T | S | undefined> = signal(undefined);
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
