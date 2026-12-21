/**
 * `<paidia-output>`'s implementation (docs/plan.md D40, D69, D174): what a playground's outputs
 * hold, wherever it is placed. `output` names one output, parts of one (`run.figures`), a group of
 * the package, or several of them; without it, what the package shows first. The playground is the
 * `playground` property (an element or a model), else the `<paidia-playground>`
 * that `for` names in the pane's own root. Loaded by the shell.
 */
import { refreshStyles } from "../core/styles.ts";
import type { Playground as Model } from "../core/facade.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import type { ArrangedPane } from "../view/arranged.ts";
import { h, set } from "../view/dom.ts";
import { createViewMessages } from "../view/messages.ts";
import type { CompareLayout } from "../view/compare.ts";
import { createPane, type Pane } from "../view/pane.ts";
import type { PaneSubject, PaneToolbar } from "../view/pane-toolbar.ts";
import { createRegions, regionContext } from "../view/regions.ts";
import { joinPlaces, type OutputPlace } from "./asks.ts";
import { BoundView } from "./bound.ts";
import { adoptElementStyles, setStates, watchSize } from "./common.ts";
import { idleSnapshot } from "./early.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { OutputMembers } from "./specs.ts";
import type { OUTPUT_ATTRIBUTES } from "../data/attributes.ts";

type Table = typeof OUTPUT_ATTRIBUTES;

/**
 * What reads the names of parts and groups and draws their pane (D174), a pane that compares
 * (D90), and the toolbar: chunks of their own, loaded when wanted.
 */
const ARRANGED = { load: () => import("../view/arranged.ts") };
const COMPARE = { load: () => import("../view/compare.ts").then((m) => m.createCompare) };
const TOOLBAR = { load: () => import("../view/pane-toolbar.ts").then((m) => m.createPaneToolbar) };

/** What a pane shows. */
type Subject = PaneSubject & Partial<Pick<ArrangedPane, "status">>;

class OutputImpl extends BoundView implements Implementation<Table>, OutputMembers {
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

  #attr(name: string): string | null {
    return this.host.getAttribute(name);
  }

  protected rebind(): void {
    const target = this.target();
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
    const how = ["layout", "chrome", "controls"].map((name) => this.#attr(name));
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
      chrome: this.#attr("chrome") === "none" ? "none" : "full",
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
        const layout: CompareLayout = this.#attr("layout") === "split" ? "split" : "unified";
        const { subject } = sides;
        const pane = createCompare({ ...common, ...sides, names: subject.names, compare, layout });
        this.#mount(pane, subject);
      } else if (arranged) {
        const pane = arranged.createArranged({ ...common, names });
        this.#mount(pane, pane);
      }
    })().catch(() => {});
  }

  /** The model whose package is not known yet. */
  #waiting: { model: Model; stop: () => void } | undefined;

  /** Binds again once `model` knows its package; nothing when no model is waited for. */
  #awaitPackage(model: Model | undefined): void {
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
  #join(model: Model | undefined): void {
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

  /** Shows `pane` for the model bound, in place of what is there. */
  #mount(pane: Pane, subject: Subject | undefined): void {
    this.#unmount();
    const wanted = this.bound;
    if (!wanted) return;
    const root = this.host.shadowRoot ?? this.host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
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
    this.#messages.configure({ overrides: this.overrides, source: wanted.catalog });
    this.#messages.watch(frame);
    this.#stopMessages = this.#messages.subscribe(() => this.#redraw());
    this.#stopSize = watchSize(this.host, mount);
    this.#off = wanted.subscribe(() => this.#redraw());
    this.#redraw();
    this.announce(wanted);
  }

  /** Draws the pane (and its toolbar, with `controls`) again from the model, and the states. */
  #redraw(): void {
    const pg = this.bound;
    const pane = this.#pane;
    if (!pg || !pane || !this.#root) return;
    const spoken = this.#messages.attrs();
    set(pane.root, "lang", spoken.lang);
    set(pane.root, "dir", spoken.dir);
    set(pane.root, "aria-label", this.#subject?.title() || undefined);
    const place = this.#place?.of;
    if (place) place.asking = false;
    pane.update();
    this.#line?.draw(this.#line.pick(pg.snapshot, { asks: place }));
    if (this.host.hasAttribute("controls") && !this.#toolbar) this.#drawToolbar(pg, pane);
    this.#toolbar?.update();
    this.#sync(pg, pane);
  }

  /** The toolbar's place, and the toolbar in it: a module of its own, loaded when the output has one. */
  #drawToolbar(pg: Model, pane: Pane): void {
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

  #sync(pg: Model, pane: Pane): void {
    const { outputs = [], status } = this.#subject ?? {};
    const all = outputs.map((id) => pg.output(id));
    const wanted: string[] = ["bound", status?.() ?? all[0]?.status ?? "idle"];
    if (outputs.some((id) => pg.state.stale.includes(id))) wanted.push("stale");
    if (all.some((o) => o.items.length > 0 && !pg.isLive(o.output))) wanted.push("seeded");
    // A question is something to show, also before its chunk is in; the reader's Cancel empties it.
    const asking = this.#place?.of.asking && !this.#root?.querySelector(".pg-region:empty");
    if (pane.empty && !asking) wanted.push("empty");
    setStates(this.states, wanted);
  }

  /** Takes the pane off the page; the model stays bound. */
  #unmount(): void {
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
    this.#unmount();
    this.bound = undefined;
    this.#asked = "";
    setStates(this.states, []);
  }

  /** Each attribute but `unstyled` says what the pane shows: it binds again (D139). */
  readonly attributes: AttributeHandlers<Table> = {
    htmlFor: () => this.changed(),
    output: () => this.changed(),
    compare: () => this.changed(),
    layout: () => this.changed(),
    controls: () => this.changed(),
    chrome: () => this.changed(),
    unstyled: () => refreshStyles(),
    load: () => this.changed(),
  };

  protected messagesChanged(): void {
    this.#messages.configure({ overrides: this.overrides, source: this.bound?.catalog });
  }

  /** The output's snapshot, whole; of several outputs the first one's. */
  get snapshot(): OutputSnapshot {
    const first = this.#subject?.outputs[0];
    return (
      (first === undefined ? undefined : this.bound?.output(first)) ??
      idleSnapshot(this.#attr("output") ?? "")
    );
  }

  override disconnected(): void {
    this.#awaitPackage(undefined);
    super.disconnected();
    this.#join(undefined);
  }
}

export type { OutputSnapshot };
export const create: Factory<OutputMembers, Table> = (host, states) => new OutputImpl(host, states);
