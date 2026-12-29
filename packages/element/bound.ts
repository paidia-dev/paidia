/**
 * What `<paidia-output>` and `<paidia-control>` share (docs/plan.md D69, D139):
 * the playground they show, found by the `playground` property or by `for` (`bind.ts`) and found
 * again whenever a `<paidia-playground>` makes or drops a model; `playground-bind` when the model
 * shown changes; the `messages` property. Each view draws the model its own way.
 */
import type { PlaygroundModel } from "../core/facade.ts";
import type { MessageOverrides } from "../core/i18n.ts";
import { warnUnknownKeys } from "../core/message-keys.ts";
import { resolveTarget, watchModels } from "./bind.ts";
import { fire } from "./common.ts";
import type { Held } from "./held.ts";
import type { ViewHeld } from "./specs.ts";
import { tell } from "./read.ts";

/** How long after the page has loaded, and after a view came into it, its playground may still come. */
const SETTLED_MS = 1000;

export abstract class BoundView {
  protected readonly host: HTMLElement;
  protected readonly states: Set<string> | undefined;
  /** The model shown; undefined while none is found. */
  protected bound: PlaygroundModel | undefined;
  readonly #held: Held<ViewHeld>;
  #explicit: unknown;
  /** The model `playground-bind` last named: a view made again for it names it no second time. */
  #announced: PlaygroundModel | undefined;
  #stopWatching: (() => void) | undefined;
  #settled: ReturnType<typeof setTimeout> | undefined;
  /**
   * The `for` that has named a playground with a model, its view drawn or not: the page may take that
   * one away, and the name was right.
   */
  #named: string | null = null;

  constructor(host: HTMLElement, states: Set<string> | undefined, held: Held<ViewHeld>) {
    this.host = host;
    this.states = states;
    this.#held = held;
    warnUnknownKeys(this.overrides ?? {});
  }

  /** The `messages` property. */
  protected get overrides(): MessageOverrides | undefined {
    return this.#held.get("messages");
  }

  /** The page set a property the shell holds (D225). */
  readonly properties = {
    messages: () => {
      warnUnknownKeys(this.overrides ?? {});
      this.messagesChanged();
    },
  };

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
    const id = this.host.getAttribute("for");
    const found = resolveTarget(this.host, this.#explicit, id);
    if (found && !this.#explicit) this.#named = id;
    return found;
  }

  /** Tells the console, once the page has settled, that `for` has named no playground (D228). */
  #checkFor = (): void => {
    clearTimeout(this.#settled);
    if (document.readyState !== "complete") {
      addEventListener("load", this.#checkFor, { once: true });
      return;
    }
    this.#settled = setTimeout(() => {
      const id = this.host.getAttribute("for");
      const root = this.host.getRootNode();
      if (
        !id ||
        id === this.#named ||
        this.#explicit ||
        !(root instanceof Document || root instanceof ShadowRoot)
      )
        return;
      if (root.getElementById(id)?.localName === "paidia-playground") return;
      tell(
        this.host,
        "for",
        id,
        "takes the id of a <paidia-playground> of the same document or shadow root, and none has this one",
      );
      this.notFound();
    }, SETTLED_MS);
  };

  /** The page has settled, and `for` has named no playground: the view gives up a place kept for it. */
  protected notFound(): void {}

  /** `playground-bind`, when the model shown is another than the one last named. */
  protected announce(model: PlaygroundModel | undefined): void {
    if (model === this.#announced) return;
    this.#announced = model;
    fire(this.host, "playground-bind", { playground: model });
  }

  /** The `playground` property or an attribute changed what the view shows: bound again on the page. */
  protected changed(): void {
    if (!this.host.isConnected) return;
    this.rebind();
    this.#checkFor();
  }

  connected(): void {
    this.#stopWatching ??= watchModels(() => this.rebind());
    this.rebind();
    this.#checkFor();
  }

  disconnected(): void {
    removeEventListener("load", this.#checkFor);
    clearTimeout(this.#settled);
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
}
