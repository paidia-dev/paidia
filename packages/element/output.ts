/**
 * `<paidia-output>`'s implementation (docs/plan.md D40, D69, D174): what a playground's outputs
 * hold, wherever it is placed. `output` names one output, parts of one (`run.figures`), a group of
 * the package, or several of them; without it, what the package shows first. The playground is the
 * `playground` property (an element or a model), else the `<paidia-playground>`
 * that `for` names in the pane's own root. Loaded by the shell.
 *
 * With `items` or `snapshot` set it shows those instead, with a playground or without one (D65,
 * D191), through a view of its own (`view/items-view.ts`). They are foreign unless the page says of
 * them, with `provenance`, that they are the site's (D225).
 */
import { refreshStyles } from "../core/styles.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import { anyForeign } from "../data/foreign-items.ts";
import type { ItemsDetail, OutputSnapshot } from "../data/snapshot.ts";
import type { Item } from "../protocol/outputs.ts";
import type { ArrangedPane } from "../view/arranged.ts";
import { h, set } from "../view/dom.ts";
import { createViewMessages } from "../view/messages.ts";
import type { CompareLayout } from "../view/compare.ts";
import { keepFocus } from "../view/focus.ts";
import type { ItemsView } from "../view/items-view.ts";
import { createPane, type Pane } from "../view/pane.ts";
import type { PaneSubject, PaneToolbar } from "../view/pane-toolbar.ts";
import { createRegions, regionContext } from "../view/regions.ts";
import { joinPlaces, type OutputPlace } from "./asks.ts";
import { BoundView } from "./bound.ts";
import { adoptElementStyles, setStates, watchSize } from "./common.ts";
import { givenItems, givenSnapshot, idleSnapshot } from "./early.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { OutputMembers, ViewHeld } from "./specs.ts";
import { OUTPUT_ATTRIBUTES } from "../data/attributes.ts";
import { attributeValue } from "./read.ts";

type Table = typeof OUTPUT_ATTRIBUTES;

/**
 * What reads the names of parts and groups and draws their pane (D174), a pane that compares
 * (D90), what draws the page's own items, and the toolbar: chunks of their own, loaded when wanted.
 */
const ARRANGED = { load: () => import("../view/arranged.ts") };
const COMPARE = { load: () => import("../view/compare.ts").then((m) => m.createCompare) };
const ITEMS = { load: () => import("../view/items-view.ts").then((m) => m.mountItems) };
const TOOLBAR = { load: () => import("../view/pane-toolbar.ts").then((m) => m.createPaneToolbar) };

/**
 * A state for `static.css` alone, and no part of the API: the element, not drawn, needs no place. That one
 * holds the place of its empty pane from the first paint until it is drawn (D106).
 */
const NO_PLACE = "_no-place";

/** What the page gives to show: a snapshot, or bare items. */
type Given =
  | { readonly snapshot: OutputSnapshot | ItemsDetail; readonly items?: undefined }
  | { readonly items: readonly Item[]; readonly snapshot?: undefined };

/** What a pane shows. */
type Subject = PaneSubject & Partial<Pick<ArrangedPane, "status">>;

class OutputImpl extends BoundView implements Implementation<Table, ViewHeld>, OutputMembers {
  /** What the attributes and the package ask for, as one text. */
  #asked = "";
  /** Undefined while the pane only keeps the place of one whose chunk loads (D106). */
  #subject: Subject | undefined;
  #pane: Pane | undefined;
  #toolbar: PaneToolbar | undefined;
  #stopMessages: (() => void) | undefined;
  #toolbarLoading = false;
  /**
   * The toolbar's place, a row of its height, from the pane's first paint until the toolbar is
   * drawn in it: nothing moves when the package and the toolbar's chunk arrive (D106).
   */
  readonly #toolbarPlace = h("div", { class: "pg-pane-toolbar", part: "toolbar" });
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #messages = createViewMessages();
  #root: HTMLElement | undefined;
  /** This element as a place where the model may ask the reader something (`asks.ts`). */
  #place: { readonly of: OutputPlace; leave(): void } | undefined;
  /** The line a program asks for, below the pane (D97). */
  #line: ReturnType<typeof createRegions> | undefined;
  #given: Given | undefined;
  /** The page's word on `#given`, which the next one it gives does not have (D225). */
  #provenance: "site" | undefined;
  /**
   * The page said `site` of what it gave before: it likely says it of this too, so the drawing waits for
   * the end of the task. Without that each item would be drawn anew twice.
   */
  #awaitsWord = false;
  /** The view of what the page gave; undefined while its chunk loads. */
  #items: ItemsView | undefined;

  #attr(name: string): string | null {
    return this.host.getAttribute(name);
  }

  /** An attribute whose row has words or is a flag, read against it (D228). */
  #value<K extends "layout" | "chrome" | "controls" | "view">(name: K) {
    return attributeValue(this.host, OUTPUT_ATTRIBUTES, name);
  }

  protected rebind(): void {
    const target = this.target();
    if (this.#given) {
      this.#bindGiven(target);
      return;
    }
    const language = target?.language;
    // Only the package says what a name stands for: until it is in, a name is an output's.
    this.#awaitPackage(language ? undefined : target);
    // No `output`: the package's first, or what it shows first where it has groups.
    const names =
      this.#attr("output")?.trim() ??
      (language?.groups.length === 0 ? language.outputs[0]?.id : "") ??
      "";
    const compare = this.#attr("compare") ?? "";
    const wanted = target && (names || language?.outputs.length) ? target : undefined;
    const isOutput = (name: string) => !language || language.outputs.some((o) => o.id === name);
    const plain = isOutput(names) && (["", "pinned"].includes(compare) || isOutput(compare));
    const view = this.#value("view");
    const how = [this.#value("layout"), this.#value("chrome"), this.#value("controls"), view];
    const asked = JSON.stringify([names, compare, plain, how]);
    if (wanted === this.bound && (!wanted || asked === this.#asked)) return;
    this.unbind();
    this.#join(wanted);
    if (!wanted) {
      this.announce(undefined);
      return;
    }
    this.bound = wanted;
    this.#asked = asked;
    const common = {
      pg: wanted,
      translator: () => this.#messages.translator(),
      chrome: this.#value("chrome") ?? "full",
      view,
      role: "group",
      asks: this.#place?.of,
      owner: this.host,
    } as const;
    /** What the pane of one output shows, whole. */
    const whole = (output: string): Subject => ({
      names: output,
      outputs: [output],
      title: () => wanted.outputs.find((o) => o.id === output)?.title ?? "",
    });
    if (compare === "") {
      // One output, whole, is the pane that every page has; for any other it keeps the place.
      this.#mount(createPane({ ...common, output: names }), plain ? whole(names) : undefined);
      if (plain) return;
    }
    const current = () => this.bound === wanted && this.#asked === asked;
    void (async () => {
      const arranged = plain ? undefined : await ARRANGED.load();
      const sides = arranged
        ? compare !== "" && arranged.sidesOf({ ...common, names }, compare)
        : {
            shown: { output: names },
            against: compare === "pinned" ? ("pinned" as const) : { output: compare },
            subject: whole(names),
          };
      const createCompare = sides && (await COMPARE.load());
      if (!current()) return;
      if (sides && createCompare) {
        const layout: CompareLayout = this.#value("layout") ?? "unified";
        const { subject } = sides;
        const pane = createCompare({ ...common, ...sides, names: subject.names, compare, layout });
        this.#mount(pane, subject);
      } else if (arranged) {
        const pane = arranged.createArranged({ ...common, names });
        this.#mount(pane, pane);
      }
    })().catch(() => {});
  }

  /** Shows what the page gave, with `model` for its buttons and links if there is one. */
  #bindGiven(model: PlaygroundModel | undefined): void {
    if (this.#items && model === this.bound) {
      if (this.#awaitsWord)
        queueMicrotask(() => {
          if (!this.#awaitsWord) return;
          this.#awaitsWord = false;
          this.#drawGiven();
        });
      else this.#drawGiven();
      return;
    }
    this.#awaitPackage(undefined);
    this.unbind();
    this.#join(undefined);
    this.bound = model;
    this.announce(model);
    void ITEMS.load()
      .then((mountItems) => {
        if (this.#items || !this.#given || this.bound !== model || !this.host.isConnected) return;
        const mount = this.#frame();
        this.#items = mountItems(mount, this.#givenProps(), () => this.#syncGiven());
        this.#stopSize = watchSize(this.host, mount);
        this.#off = model?.subscribe(() => this.#drawGiven());
        this.#syncGiven();
      })
      .catch(() => {});
  }

  #givenProps() {
    return {
      ...this.#given,
      playground: this.bound,
      output: this.#attr("output") || undefined,
      language: this.#attr("language") || undefined,
      base: this.#attr("base") || undefined,
      chrome: this.#value("chrome") ?? "full",
      view: this.#value("view"),
      messages: this.overrides,
      owner: this.#provenance === "site" && !this.#givenForeign() ? this.host : undefined,
    } as const;
  }

  /** What the page gave says itself that a foreign run made it: nothing said of it later counts (D225). */
  #givenForeign(): boolean {
    const { snapshot, items = snapshot?.items ?? [] } = this.#given ?? {};
    return snapshot?.foreign === true || anyForeign(items);
  }

  #drawGiven(): void {
    if (!this.#given) return;
    this.#items?.update(this.#givenProps());
    this.#syncGiven();
  }

  #syncGiven(): void {
    const { snapshot } = this.#given ?? {};
    const wanted: string[] = [this.bound ? "mounted" : NO_PLACE];
    if (snapshot) wanted.push(snapshot.status);
    if (snapshot && this.bound?.isStale(snapshot)) wanted.push("stale");
    if (this.items.length === 0) wanted.push("empty");
    else if (!this.#items?.live) wanted.push("seeded");
    setStates(this.states, wanted);
  }

  /** The page gives something else to show, or nothing: then the playground's output again. */
  #give(given: Given | undefined): void {
    const had = this.#given;
    this.#given = given;
    this.#awaitsWord = this.#provenance === "site";
    this.#provenance = undefined;
    if (had && !given) this.unbind();
    this.changed();
  }

  /** The model whose package is not known yet. */
  #waiting: { model: PlaygroundModel; stop: () => void } | undefined;

  /** Binds again once `model` knows its package; nothing when no model is waited for. */
  #awaitPackage(model: PlaygroundModel | undefined): void {
    if (this.#waiting?.model === model) return;
    this.#waiting?.stop();
    this.#waiting = undefined;
    if (!model) return;
    const stop = model.subscribe(() => {
      if (model.language) this.changed();
    });
    this.#waiting = { model, stop };
  }

  /** This element is a place where `model` may ask, and no longer one for another. */
  #join(model: PlaygroundModel | undefined): void {
    if (this.#place?.of.pg === model) return;
    this.#place?.leave();
    this.#place = undefined;
    if (!model) return;
    const of: OutputPlace = {
      pg: model,
      host: this.host,
      shown: () => this.host,
      outputs: () => this.#subject?.outputs ?? [],
      draw: () => this.#redraw(),
      asking: false,
    };
    this.#place = { of, leave: joinPlaces(of) };
  }

  /** An empty box in the shadow root, with the element's sheets, in place of what is there. */
  #frame(): HTMLElement {
    const root = this.host.shadowRoot ?? this.host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    return mount;
  }

  /** Shows `pane` for the model bound, in place of what is there. */
  #mount(pane: Pane, subject: Subject | undefined): void {
    this.#unmount();
    const wanted = this.bound;
    if (!wanted) return;
    const mount = this.#frame();
    const frame = h("div", { class: "pg pg-pane", part: "root" }, ...pane.nodes);
    mount.append(frame);
    this.#root = frame;
    this.#pane = pane;
    this.#subject = subject;
    const line = createRegions(
      ["below-output"],
      regionContext(wanted, () => this.#messages.translator()),
      () => {
        const hosts = line.hosts("below-output");
        if (hosts.length > 0) frame.append(...hosts);
        else frame.querySelector(":scope > .pg-region")?.remove();
      },
    );
    this.#line = line;
    this.#messages.configure({ overrides: this.overrides, source: wanted.packages });
    this.#messages.watch(frame);
    this.#stopMessages = this.#messages.subscribe(() => this.#redraw());
    this.#stopSize = watchSize(this.host, mount);
    this.#off = wanted.subscribe(() => this.#redraw());
    this.#redraw();
    this.announce(wanted);
  }

  /** Draws the pane (and its toolbar, with `controls`) again from the model, and the states. */
  #redraw(): void {
    if (this.bound) keepFocus(this.host, this.bound, () => this.#draw());
  }

  #draw(): void {
    const pg = this.bound;
    const pane = this.#pane;
    if (!pg || !pane || !this.#root) return;
    const spoken = this.#messages.attrs();
    set(pane.root, "lang", spoken.lang);
    set(pane.root, "dir", spoken.dir);
    set(pane.root, "aria-label", this.#subject?.title?.() || undefined);
    const place = this.#place?.of;
    if (place) place.asking = false;
    pane.update();
    this.#line?.draw(this.#line.pick(pg.snapshot, { asks: place }));
    if (this.#value("controls") && !this.#toolbar) this.#drawToolbar(pg, pane);
    this.#toolbar?.update();
    this.#sync(pg, pane);
  }

  /** The toolbar's place, and the toolbar in it: a module of its own, loaded when the output has one. */
  #drawToolbar(pg: PlaygroundModel, pane: Pane): void {
    // Only the loaded package says which outputs it has: until then the place is kept.
    const subject = pg.language && this.#subject;
    if (subject?.outputs.length === 0) this.#toolbarPlace.remove();
    else if (this.#toolbarPlace.parentNode !== pane.root) pane.root.prepend(this.#toolbarPlace);
    if (subject?.outputs.length && !this.#toolbarLoading) {
      this.#toolbarLoading = true;
      void TOOLBAR.load().then(
        (createPaneToolbar) => {
          this.#toolbarLoading = false;
          if (this.#pane !== pane) return;
          this.#toolbar = createPaneToolbar(pg, subject, () => this.#messages.translator());
          this.#toolbarPlace.replaceWith(this.#toolbar.node);
        },
        () => {
          this.#toolbarLoading = false;
        },
      );
    }
  }

  #sync(pg: PlaygroundModel, pane: Pane): void {
    const { outputs = [], status } = this.#subject ?? {};
    const all = outputs.map((id) => pg.output(id));
    const wanted: string[] = ["mounted", status?.() ?? all[0]?.status ?? "idle"];
    if (outputs.some((id) => pg.state.stale.includes(id))) wanted.push("stale");
    if (all.some((o) => o.items.length > 0 && !pg.isCurrent(o.output))) wanted.push("seeded");
    // A question is something to show, also before its chunk is in; the reader's Cancel empties it.
    const asking = this.#place?.of.asking && !this.#root?.querySelector(".pg-region:empty");
    if (pane.empty && !asking) wanted.push("empty");
    setStates(this.states, wanted);
  }

  /** Takes the pane off the page; the model stays bound. */
  #unmount(): void {
    this.#items?.destroy();
    this.#items = undefined;
    this.#stopMessages?.();
    this.#stopMessages = undefined;
    this.#messages.destroy();
    this.#messages = createViewMessages();
    this.#toolbar?.destroy();
    this.#toolbar = undefined;
    this.#toolbarLoading = false;
    this.#line?.destroy();
    this.#line = undefined;
    this.#pane?.destroy();
    this.#pane = undefined;
    this.#subject = undefined;
    this.#root = undefined;
    this.#stopSize?.();
    this.#stopSize = undefined;
    this.#off?.();
    this.#off = undefined;
    this.host.shadowRoot?.replaceChildren();
  }

  protected unbind(): void {
    // The place is for the first pane: one that was drawn, and whose playground went, leaves none.
    const drawn = this.bound || this.states?.has(NO_PLACE);
    this.#unmount();
    this.bound = undefined;
    this.#asked = "";
    setStates(this.states, drawn ? [NO_PLACE] : []);
  }

  protected override notFound(): void {
    if (!this.bound) this.states?.add(NO_PLACE);
  }

  /** Each attribute but `unstyled` says what the pane shows: it binds again (D139). */
  readonly attributes: AttributeHandlers<Table> = {
    htmlFor: () => this.changed(),
    output: () => this.changed(),
    view: () => this.changed(),
    compare: () => this.changed(),
    layout: () => this.changed(),
    controls: () => this.changed(),
    chrome: () => this.changed(),
    language: () => this.changed(),
    base: () => this.changed(),
    unstyled: () => refreshStyles(),
    load: () => this.changed(),
  };

  protected messagesChanged(): void {
    if (this.#given) this.#drawGiven();
    else this.#messages.configure({ overrides: this.overrides, source: this.bound?.packages });
  }

  /**
   * The snapshot the page gave, or one of the items it gave; else the output's, whole; of several
   * outputs the first one's.
   */
  get snapshot(): OutputSnapshot {
    if (this.#given) {
      const { snapshot, items = [] } = this.#given;
      const language = this.#attr("language") ?? "";
      const named = idleSnapshot(this.#attr("output") ?? "");
      const shown = snapshot ?? { ...named, language, items: [...items], status: "ok" };
      // What a foreign run made stays so for who seeds or stores the snapshot (D225).
      return this.#givenForeign() ? { ...shown, foreign: true } : shown;
    }
    const first = this.#subject?.outputs[0];
    return (
      (first === undefined ? undefined : this.bound?.output(first)) ??
      idleSnapshot(this.#attr("output") ?? "")
    );
  }

  /** Checked by the shell. Nothing takes back a snapshot, not items given since. */
  set snapshot(value: unknown) {
    if (value) this.#give({ snapshot: givenSnapshot(value as OutputSnapshot) });
    else if (this.#given?.snapshot) this.#give(undefined);
  }

  get items(): Item[] {
    return [...this.snapshot.items];
  }

  /** Checked by the shell. Nothing takes back items, not a snapshot given since. */
  set items(value: unknown) {
    if (value) this.#give({ items: givenItems(value as Item[]) });
    else if (this.#given?.items) this.#give(undefined);
  }

  get provenance(): "site" | "foreign" {
    return this.#provenance ?? "foreign";
  }

  /** Checked by the shell. The page's word on what it gave last, and on nothing it gives later (D225). */
  set provenance(value: unknown) {
    this.#provenance = value === "site" && this.#given ? "site" : undefined;
    this.#awaitsWord = false;
    if (this.#given) this.changed();
  }

  override disconnected(): void {
    this.#awaitPackage(undefined);
    super.disconnected();
    this.#join(undefined);
  }
}

export type { OutputSnapshot };
export const create: Factory<OutputMembers, Table, ViewHeld> = (host, states, _internals, held) =>
  new OutputImpl(host, states, held);
