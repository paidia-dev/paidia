/**
 * `<paidia-items>`'s implementation (docs/plan.md D65, D69): items a
 * page holds, drawn as a pane draws them. Given a snapshot (an `ItemsDetail`
 * or a stored one) or plain items; its buttons act only while the snapshot is
 * live in the bound playground. Loaded by the shell.
 */
import { refreshStyles } from "../core/styles.ts";
import type { ItemsDetail, OutputSnapshot } from "../data/snapshot.ts";
import type { Item } from "../protocol/outputs.ts";
import { type ItemsView, type ItemsViewProps, mountItems } from "../view/items-view.ts";
import { BoundView } from "./bound.ts";
import { adoptElementStyles, setStates, watchSize } from "./common.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { ItemsMembers } from "./specs.ts";
import type { ITEMS_ATTRIBUTES } from "../data/attributes.ts";

type Shown = OutputSnapshot | ItemsDetail;
type Table = typeof ITEMS_ATTRIBUTES;

class ItemsImpl extends BoundView implements Implementation<Table>, ItemsMembers {
  #view: ItemsView | undefined;
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #snapshot: Shown | undefined;
  #items: readonly Item[] | undefined;

  /** What the view draws: the element's attributes and properties. */
  #props(): ItemsViewProps {
    const h = this.host;
    return {
      snapshot: this.#snapshot,
      items: this.#items,
      playground: this.bound,
      output: h.getAttribute("output") || undefined,
      readonly: h.hasAttribute("readonly"),
      language: h.getAttribute("language") || undefined,
      base: h.getAttribute("base") || undefined,
      messages: this.overrides,
      chrome: h.getAttribute("chrome") === "none" ? "none" : "full",
      owner: h,
    };
  }

  #draw(): void {
    this.#view?.update(this.#props());
  }

  protected rebind(): void {
    const target = this.target();
    if (target === this.bound && this.#view) return;
    this.bound = target;
    this.#off?.();
    this.#off = target?.subscribe(() => {
      this.#draw();
      this.#sync();
    });
    this.#remount();
    this.#sync();
    this.announce(target);
  }

  #remount(): void {
    this.#view?.destroy();
    this.#stopSize?.();
    const root = this.host.shadowRoot ?? this.host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    this.#view = mountItems(mount, this.#props(), () => this.#sync());
    this.#stopSize = watchSize(this.host, mount);
  }

  #sync(): void {
    const snapshot = this.#snapshot;
    const items = this.#items;
    const wanted: string[] = [];
    if (!snapshot && !(items && items.length > 0)) wanted.push("empty");
    if (this.bound) wanted.push("bound");
    if (this.#view?.live) wanted.push("live");
    if (this.bound && snapshot && this.bound.isStale(snapshot)) wanted.push("stale");
    setStates(this.states, wanted);
  }

  override connected(): void {
    if (!this.#view) this.#remount();
    super.connected();
    this.#sync();
  }

  protected unbind(): void {
    this.#view?.destroy();
    this.#view = undefined;
    this.#stopSize?.();
    this.#stopSize = undefined;
    this.#off?.();
    this.#off = undefined;
    this.bound = undefined;
    this.host.shadowRoot?.replaceChildren();
  }

  /** `for` binds again; the others are what the view draws (D139). */
  readonly attributes: AttributeHandlers<Table> = {
    htmlFor: () => this.changed(),
    output: () => this.changed(),
    chrome: () => this.changed(),
    readOnly: () => this.changed(),
    language: () => this.changed(),
    base: () => this.changed(),
    unstyled: () => refreshStyles(),
    load: () => this.changed(),
  };

  /** Bound again on the page, and drawn again: the view also draws what it holds unbound. */
  protected override changed(): void {
    super.changed();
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

  get items(): Item[] {
    return [...(this.#snapshot?.items ?? this.#items ?? [])];
  }

  /** Checked by the shell: items, or nothing. */
  set items(value: unknown) {
    this.#snapshot = undefined;
    this.#items = Array.isArray(value) ? (value as Item[]) : undefined;
    this.#draw();
    this.#sync();
  }

  protected messagesChanged(): void {
    this.#draw();
    this.#sync();
  }
}

export const create: Factory<ItemsMembers, Table> = (host, states) => new ItemsImpl(host, states);
