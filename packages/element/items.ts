/**
 * `<paidia-items>`'s implementation (docs/plan.md D65, D69): items a
 * page holds, drawn as a pane draws them. Given a snapshot (an `ItemsDetail`
 * or a stored one) or plain items; its buttons act only while the snapshot is
 * live in the bound playground. Loaded by the shell.
 */
import type { MessageOverrides } from "../core/i18n.ts";
import type { Playground as Model } from "../core/facade.ts";
import { refreshStyles } from "../core/styles.ts";
import type { ItemsDetail, OutputSnapshot } from "../data/snapshot.ts";
import { type ItemsView, type ItemsViewProps, mountItems } from "../view/items-view.ts";
import { resolveTarget, watchModels } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates, watchSize } from "./common.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { ItemsMembers } from "./specs.ts";
import type { ITEMS_ATTRIBUTES } from "../data/attributes.ts";

type Shown = OutputSnapshot | ItemsDetail;
type Table = typeof ITEMS_ATTRIBUTES;

class ItemsImpl implements Implementation<Table>, ItemsMembers {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  #explicit: unknown;
  #bound: Model | undefined;
  #view: ItemsView | undefined;
  #stopWatching: (() => void) | undefined;
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #snapshot: Shown | undefined;
  #items: readonly unknown[] | undefined;
  #messages: MessageOverrides | undefined;

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    this.#host = host;
    this.#states = states;
  }

  /** What the view draws: the element's attributes and properties. */
  #props(): ItemsViewProps {
    const h = this.#host;
    return {
      snapshot: this.#snapshot,
      items: this.#items,
      playground: this.#bound,
      output: h.getAttribute("output") || undefined,
      readonly: h.hasAttribute("readonly"),
      language: h.getAttribute("language") || undefined,
      base: h.getAttribute("base") || undefined,
      messages: this.#messages,
      chrome: h.getAttribute("chrome") === "none" ? "none" : "full",
      owner: h,
    };
  }

  #draw(): void {
    this.#view?.update(this.#props());
  }

  #rebind(): void {
    const target = resolveTarget(this.#host, this.#explicit, this.#host.getAttribute("for"));
    if (target === this.#bound && this.#view) return;
    const had = this.#bound;
    this.#bound = target;
    this.#off?.();
    this.#off = target?.subscribe(() => {
      this.#draw();
      this.#sync();
    });
    this.#remount();
    this.#sync();
    if (target !== had) fire(this.#host, "playground-bind", { playground: target ?? null });
  }

  #remount(): void {
    this.#view?.destroy();
    this.#stopSize?.();
    const root = this.#host.shadowRoot ?? this.#host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.#host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    this.#view = mountItems(mount, this.#props(), () => this.#sync());
    this.#stopSize = watchSize(this.#host, mount);
  }

  #sync(): void {
    const snapshot = this.#snapshot;
    const items = this.#items;
    const wanted: string[] = [];
    if (!snapshot && !(items && items.length > 0)) wanted.push("empty");
    if (this.#bound) wanted.push("bound");
    if (this.#view?.live) wanted.push("live");
    if (this.#bound && snapshot && this.#bound.isStale(snapshot)) wanted.push("stale");
    setStates(this.#states, wanted);
  }

  connected(): void {
    this.#stopWatching ??= watchModels(() => this.#rebind());
    if (!this.#view) this.#remount();
    this.#rebind();
    this.#sync();
  }

  disconnected(): void {
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    this.#view?.destroy();
    this.#view = undefined;
    this.#stopSize?.();
    this.#stopSize = undefined;
    this.#off?.();
    this.#off = undefined;
    const had = this.#bound;
    this.#bound = undefined;
    this.#host.shadowRoot?.replaceChildren();
    if (had) fire(this.#host, "playground-bind", { playground: null });
  }

  moved(): void {}

  /** `for` binds again; the others are what the view draws (D139). */
  readonly attributes: AttributeHandlers<Table> = {
    htmlFor: () => this.#changed(),
    output: () => this.#changed(),
    chrome: () => this.#changed(),
    readOnly: () => this.#changed(),
    language: () => this.#changed(),
    base: () => this.#changed(),
    unstyled: () => refreshStyles(),
    load: () => this.#changed(),
  };

  #changed(): void {
    if (this.#host.isConnected) this.#rebind();
    this.#draw();
    this.#sync();
  }

  get playground(): Model | undefined {
    return this.#bound;
  }

  set playground(value: unknown) {
    this.#explicit = value;
    if (this.#host.isConnected) this.#rebind();
    this.#draw();
    this.#sync();
  }

  get snapshot(): Shown | undefined {
    return this.#snapshot;
  }

  set snapshot(value: unknown) {
    this.#items = undefined;
    this.#snapshot = value === null || value === undefined ? undefined : (value as Shown);
    this.#draw();
    this.#sync();
  }

  get items(): unknown[] {
    return [...(this.#snapshot?.items ?? this.#items ?? [])];
  }

  set items(value: unknown) {
    this.#snapshot = undefined;
    this.#items = Array.isArray(value) ? value : undefined;
    this.#draw();
    this.#sync();
  }

  get messages(): MessageOverrides | undefined {
    return this.#messages;
  }

  set messages(value: unknown) {
    this.#messages = messagesOf(value);
    this.#draw();
    this.#sync();
  }
}

export const create: Factory<ItemsMembers, Table> = (host, states) => new ItemsImpl(host, states);
