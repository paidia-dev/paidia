// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/angular` (docs/plan.md D89, D127): the elements as standalone components on
 * their own selectors (`Playground`, `PlaygroundOutput`,
 * `PlaygroundControl`, `PlaygroundTabs`), with signal inputs, `output()`s and `value = model<string>()`, so a
 * template needs no `CUSTOM_ELEMENTS_SCHEMA`, is type-checked and works zoneless; signals
 * over the model; and `itemView` and `controlView` (an Angular component as the view of an item
 * kind or a control, docs/plan.md D124). The components are printed from the elements' API
 * (`packages/adapters/gen`) and compiled by `ngc` in partial mode, Angular's library format.
 * Angular 22 or later; `[formField]` of a signal form needs `@angular/forms` 22 or later.
 *
 *   <paidia-playground language="python" [(value)]="code" (items)="log($event)" />
 *   <paidia-playground language="python" [formField]="form.code" />
 *
 *   engine = playgroundSignal(this.pg, (s) => s.state.engine);
 */
import {
  type ElementRef,
  effect,
  isSignal,
  type Signal,
  computed,
  signal,
  untracked,
  type WritableSignal,
} from "@angular/core";
import type {
  PaidiaPlaygroundElement,
  PlaygroundModel,
  PlaygroundSnapshot,
} from "@paidia/core/element";
import { follow, read, type Selectable } from "./generated/host.ts";

export * from "./generated/components.ts";
export { defineElements, type Selectable } from "./generated/host.ts";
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
 * The model of a playground as a signal: `source` is read in an effect (it may read signals, such as
 * `viewChild()`), and may give the model, the element or an `ElementRef` of it. For an element, the
 * signal is `undefined` until the element has made its model, on the server, and once the element
 * has left the page; it follows the element when a change (of `language`, say) makes a new one.
 * Call in an injection context.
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
    const target = value && (isRef(value) ? value.nativeElement : value);
    // On a server an element is none of the browser's: it has no listeners and makes no model.
    if (target && isElement(target)) {
      model.set(undefined);
      if (typeof customElements !== "undefined")
        // The element makes its new model while Angular writes the attribute, in a rendering, which
        // allows no write of its own.
        onCleanup(follow(target, (next) => untracked(() => model.set(next))));
    } else model.set(target ?? undefined);
  });
  return model.asReadonly();
}

/**
 * The model's snapshot, or the part `pick` returns (kept identical while that part does not
 * change), as a signal typed by that model's snapshot; `undefined` while there is no model.
 * `playground` is any model (an element's, `createPlayground()`'s or `createModel()`'s), a signal
 * of one, or a function (as `elementPlayground` takes); a signal that `pick` reads is followed too.
 * Call in an injection context: the subscription ends with it.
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
  /** Counts the changes of the model: the part is read again after each. */
  const changes = signal(0);
  effect((onCleanup) => {
    const whole = model()?.select((snapshot) => snapshot);
    if (whole) onCleanup(whole.subscribe(() => untracked(() => changes.update((n) => n + 1))));
  });
  let kept: T | S | undefined;
  return computed(() => {
    changes();
    const current = model();
    kept = current ? read(current, pick, kept) : undefined;
    return kept;
  });
}
