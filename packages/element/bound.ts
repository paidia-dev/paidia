/**
 * What `<paidia-output>` and `<paidia-control>` share (docs/plan.md D69, D139):
 * the playground they show, found by the `playground` property or by `for` (`bind.ts`) and found
 * again whenever a `<paidia-playground>` makes or drops a model; `playground-bind` when the model
 * shown changes; the `messages` property. Each view draws the model its own way.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import { resolveTarget, watchModels } from "./bind.ts";
import { fire, messagesOf } from "./common.ts";

export abstract class BoundView {
  protected readonly host: HTMLElement;
  protected readonly states: Set<string> | undefined;
  /** The model shown; undefined while none is found. */
  protected bound: PlaygroundModel | undefined;
  /** The `messages` property, checked. */
  protected overrides: MessageOverrides | undefined;
  #explicit: unknown;
  /** The model `playground-bind` last named: a view made again for it names it no second time. */
  #announced: PlaygroundModel | undefined;
  #stopWatching: (() => void) | undefined;

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    this.host = host;
    this.states = states;
  }

  /** Finds the model again and shows it, or shows nothing. */
  protected abstract rebind(): void;
  /** Lets the model go and empties the view: the element left the page. */
  protected abstract unbind(): void;
  /** The `messages` property changed. */
  protected abstract messagesChanged(): void;

  /** The `playground` property as the page set it: a model, an element, or nothing. */
  protected get explicit(): unknown {
    return this.#explicit;
  }

  /** The model the view is for: its `playground` value, else the one `for` names in its root. */
  protected target(): PlaygroundModel | undefined {
    return resolveTarget(this.host, this.#explicit, this.host.getAttribute("for"));
  }

  /** `playground-bind`, when the model shown is another than the one last named. */
  protected announce(model: PlaygroundModel | undefined): void {
    if (model === this.#announced) return;
    this.#announced = model;
    fire(this.host, "playground-bind", { playground: model ?? null });
  }

  /** The `playground` property or an attribute changed what the view shows: bound again on the page. */
  protected changed(): void {
    if (this.host.isConnected) this.rebind();
  }

  connected(): void {
    this.#stopWatching ??= watchModels(() => this.rebind());
    this.rebind();
  }

  disconnected(): void {
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    this.unbind();
    this.announce(undefined);
  }

  moved(): void {}

  get playground(): PlaygroundModel | undefined {
    return this.bound;
  }

  set playground(value: unknown) {
    this.#explicit = value;
    this.changed();
  }

  get messages(): MessageOverrides | undefined {
    return this.overrides;
  }

  set messages(value: unknown) {
    this.overrides = messagesOf(value);
    this.messagesChanged();
  }
}
