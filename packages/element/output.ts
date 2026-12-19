/**
 * `<paidia-output>`'s implementation (docs/plan.md D40, D69): one
 * output of a playground, wherever it is placed. The playground is the
 * `playground` property (an element or a model), else the `<paidia-playground>`
 * that `for` names in the pane's own root. Loaded by the shell.
 */
import { refreshStyles } from "../core/styles.ts";
import type { Playground as Model } from "../core/facade.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { h, set } from "../view/dom.ts";
import { createViewMessages } from "../view/messages.ts";
import type { CompareLayout } from "../view/compare.ts";
import { createPane, type Pane } from "../view/pane.ts";
import type { PaneToolbar } from "../view/pane-toolbar.ts";
import { BoundView } from "./bound.ts";
import { adoptElementStyles, setStates, watchSize } from "./common.ts";
import { idleSnapshot } from "./early.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { OutputMembers } from "./specs.ts";
import type { OUTPUT_ATTRIBUTES } from "../data/attributes.ts";

type Table = typeof OUTPUT_ATTRIBUTES;

/** A pane that compares (D90), and an output's toolbar: chunks of their own, loaded when wanted. */
const COMPARE = { load: () => import("../view/compare.ts").then((m) => m.createCompare) };
const TOOLBAR = { load: () => import("../view/pane-toolbar.ts").then((m) => m.createPaneToolbar) };

class OutputImpl extends BoundView implements Implementation<Table>, OutputMembers {
  #boundOutput = "";
  /** What else the pane was made for: what it compares with and how (D90), its chrome and controls. */
  #boundHow = "";
  #pane: Pane | undefined;
  #toolbar: PaneToolbar | undefined;
  #stopMessages: (() => void) | undefined;
  #toolbarLoading = false;
  /**
   * The toolbar's place, a row of its height, from the pane's first paint until the toolbar is
   * drawn in it: nothing moves when the package and the toolbar's chunk arrive (D106).
   */
  readonly #place = h("div", { class: "pg-pane-toolbar", part: "toolbar" });
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #messages = createViewMessages();
  #root: HTMLElement | undefined;

  #attr(name: string): string | null {
    return this.host.getAttribute(name);
  }

  protected rebind(): void {
    const target = this.target();
    // No `output`: the playground's first, once its package says which that is.
    const output = this.#attr("output") ?? target?.outputs[0]?.id ?? "";
    this.#awaitOutputs(output === "" ? target : undefined);
    const compare = this.#attr("compare") ?? "";
    const layout: CompareLayout = this.#attr("layout") === "split" ? "split" : "unified";
    const wanted = target && output ? target : undefined;
    const chrome = this.#attr("chrome") === "none" ? "none" : "full";
    const controls = this.host.hasAttribute("controls");
    const how = `${compare}|${layout}|${chrome}|${controls}`;
    if (wanted === this.bound && output === this.#boundOutput && how === this.#boundHow) return;
    this.unbind();
    if (!wanted) {
      this.announce(undefined);
      return;
    }
    this.bound = wanted;
    this.#boundOutput = output;
    this.#boundHow = how;
    const translator = () => this.#messages.translator();
    // A pane that compares is a module of its own, loaded with the first one (D90).
    const pane: Pane | Promise<Pane> = compare
      ? COMPARE.load().then((createCompare) =>
          createCompare({ pg: wanted, output, compare, layout, translator, chrome }),
        )
      : createPane({
          pg: wanted,
          output,
          translator,
          chrome,
          // The consent question shows in the pane of the run that asked, here too with the controls (D93).
          notice: controls,
          owner: this.host,
        });
    if (pane instanceof Promise)
      void pane.then(
        (made) => {
          if (this.bound === wanted && this.#boundHow === how) this.#mount(wanted, made);
          else made.destroy();
        },
        () => {},
      );
    else this.#mount(wanted, pane);
  }

  /** The model whose outputs are not known yet, while the pane waits for its first. */
  #waiting: { model: Model; stop: () => void } | undefined;

  /** Binds again once `model` knows its outputs; nothing when no model is waited for. */
  #awaitOutputs(model: Model | undefined): void {
    if (this.#waiting?.model === model) return;
    this.#waiting?.stop();
    this.#waiting = undefined;
    if (!model) return;
    const stop = model.subscribe(() => {
      if (model.outputs.length > 0) this.changed();
    });
    this.#waiting = { model, stop };
  }

  #mount(wanted: Model, pane: Pane): void {
    const root = this.host.shadowRoot ?? this.host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    const frame = h("div", { class: "pg pg-pane", part: "root" }, ...pane.nodes);
    mount.append(frame);
    this.#root = frame;
    this.#pane = pane;
    this.#messages.configure({ overrides: this.overrides, source: wanted.catalog });
    this.#messages.watch(frame);
    this.#stopMessages = this.#messages.subscribe(() => this.#redraw());
    this.#stopSize = watchSize(this.host, mount);
    this.#off = wanted.subscribe(() => {
      this.#redraw();
      this.#sync();
    });
    this.#redraw();
    this.#sync();
    this.announce(wanted);
  }

  /** Draws the pane (and its toolbar, with `controls`) again from the model. */
  #redraw(): void {
    const pg = this.bound;
    const pane = this.#pane;
    if (!pg || !pane || !this.#root) return;
    const spoken = this.#messages.attrs();
    set(pane.root, "lang", spoken.lang);
    set(pane.root, "dir", spoken.dir);
    pane.update();
    if (this.host.hasAttribute("controls") && !this.#toolbar) this.#drawToolbar(pg, pane);
    this.#toolbar?.update();
  }

  /** The toolbar's place, and the toolbar in it: a module of its own, loaded when the output has one. */
  #drawToolbar(pg: Model, pane: Pane): void {
    // Only the loaded package says which outputs it has: until then the place is kept.
    const known = pg.language !== undefined;
    const its = pg.outputs.some((o) => o.id === this.#boundOutput);
    if (known && !its) this.#place.remove();
    else if (this.#place.parentNode !== pane.root) pane.root.prepend(this.#place);
    if (its && !this.#toolbarLoading) {
      this.#toolbarLoading = true;
      void TOOLBAR.load().then(
        (createPaneToolbar) => {
          this.#toolbarLoading = false;
          if (this.#pane !== pane) return;
          this.#toolbar = createPaneToolbar(pg, this.#boundOutput, () =>
            this.#messages.translator(),
          );
          this.#place.replaceWith(this.#toolbar.node);
        },
        () => {
          this.#toolbarLoading = false;
        },
      );
    }
  }

  #sync(): void {
    const target = this.bound;
    if (!target) {
      setStates(this.states, []);
      return;
    }
    const snapshot = target.output(this.#boundOutput);
    const wanted = ["bound", snapshot.status];
    if (target.state.stale.includes(this.#boundOutput)) wanted.push("stale");
    if (target.isLive(this.#boundOutput) === false && snapshot.items.length > 0)
      wanted.push("seeded");
    setStates(this.states, wanted);
  }

  protected unbind(): void {
    this.#stopMessages?.();
    this.#stopMessages = undefined;
    this.#messages.destroy();
    this.#messages = createViewMessages();
    this.#toolbar?.destroy();
    this.#toolbar = undefined;
    this.#toolbarLoading = false;
    this.#pane?.destroy();
    this.#pane = undefined;
    this.#root = undefined;
    this.#stopSize?.();
    this.#stopSize = undefined;
    this.#off?.();
    this.#off = undefined;
    this.bound = undefined;
    this.#boundOutput = "";
    this.#boundHow = "";
    this.host.shadowRoot?.replaceChildren();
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

  get snapshot(): OutputSnapshot {
    return this.bound?.output(this.#boundOutput) ?? idleSnapshot(this.#attr("output") ?? "");
  }

  override disconnected(): void {
    this.#awaitOutputs(undefined);
    super.disconnected();
  }
}

export type { OutputSnapshot };
export const create: Factory<OutputMembers, Table> = (host, states) => new OutputImpl(host, states);
