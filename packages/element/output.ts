/**
 * `<paidia-output>`'s implementation (docs/plan.md D40, D69): one
 * output of a playground, wherever it is placed. The playground is the
 * `playground` property (an element or a model), else the `<paidia-playground>`
 * that `for` names in the pane's own root. Loaded by the shell.
 */
import type { MessageOverrides } from "../core/i18n.ts";
import { refreshStyles } from "../core/styles.ts";
import type { Playground as Model } from "../core/facade.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { h, set } from "../view/dom.ts";
import { createViewMessages } from "../view/messages.ts";
import type { CompareLayout } from "../view/compare.ts";
import { createPane, type Pane } from "../view/pane.ts";
import type { PaneToolbar } from "../view/pane-toolbar.ts";
import { resolveTarget, watchModels } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates, watchSize } from "./common.ts";
import { idleSnapshot } from "./early.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { OutputMembers } from "./specs.ts";
import type { OUTPUT_ATTRIBUTES } from "../data/attributes.ts";

type Table = typeof OUTPUT_ATTRIBUTES;

class OutputImpl implements Implementation<Table>, OutputMembers {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  #explicit: unknown;
  #bound: Model | undefined;
  #boundOutput = "";
  /** What else the pane was made for: what it compares with and how (D90), its chrome and controls. */
  #boundHow = "";
  /** The playground `playground-bind` last named: a pane made again for it names it no second time. */
  #announced: Model | undefined;
  #pane: Pane | undefined;
  #toolbar: PaneToolbar | undefined;
  #stopMessages: (() => void) | undefined;
  #toolbarLoading = false;
  #stopWatching: (() => void) | undefined;
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #messages = createViewMessages();
  #overrides: MessageOverrides | undefined;
  #root: HTMLElement | undefined;

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    this.#host = host;
    this.#states = states;
  }

  #attr(name: string): string | null {
    return this.#host.getAttribute(name);
  }

  #target(): Model | undefined {
    return resolveTarget(this.#host, this.#explicit, this.#attr("for"));
  }

  #rebind(): void {
    const target = this.#target();
    const output = this.#attr("output") ?? "";
    const compare = this.#attr("compare") ?? "";
    const layout: CompareLayout = this.#attr("layout") === "split" ? "split" : "unified";
    const wanted = target && output ? target : undefined;
    const chrome = this.#attr("chrome") === "none" ? "none" : "full";
    const controls = this.#host.hasAttribute("controls");
    const how = `${compare}|${layout}|${chrome}|${controls}`;
    if (wanted === this.#bound && output === this.#boundOutput && how === this.#boundHow) return;
    this.#clear();
    if (!wanted) {
      this.#announce(undefined);
      return;
    }
    this.#bound = wanted;
    this.#boundOutput = output;
    this.#boundHow = how;
    const translator = () => this.#messages.translator();
    // A pane that compares is a module of its own, loaded with the first one (D90).
    const pane: Pane | Promise<Pane> = compare
      ? import("../view/compare.ts").then((m) =>
          m.createCompare({ pg: wanted, output, compare, layout, translator, chrome }),
        )
      : createPane({
          pg: wanted,
          output,
          translator,
          chrome,
          // The consent question shows in the pane of the run that asked, here too with the controls (D93).
          notice: controls,
          owner: this.#host,
        });
    if (pane instanceof Promise)
      void pane.then(
        (made) => {
          if (this.#bound === wanted && this.#boundHow === how) this.#mount(wanted, made);
          else made.destroy();
        },
        () => {},
      );
    else this.#mount(wanted, pane);
  }

  #mount(wanted: Model, pane: Pane): void {
    const root = this.#host.shadowRoot ?? this.#host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.#host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    const frame = h("div", { class: "pg pg-pane", part: "root" }, ...pane.nodes);
    mount.append(frame);
    this.#root = frame;
    this.#pane = pane;
    this.#messages.configure({ overrides: this.#overrides, source: wanted.catalog });
    this.#messages.watch(frame);
    this.#stopMessages = this.#messages.subscribe(() => this.#redraw());
    this.#stopSize = watchSize(this.#host, mount);
    this.#off = wanted.subscribe(() => {
      this.#redraw();
      this.#sync();
    });
    this.#redraw();
    this.#sync();
    this.#announce(wanted);
  }

  /** `playground-bind`, when the playground the pane shows is another than the one last named. */
  #announce(playground: Model | undefined): void {
    if (playground === this.#announced) return;
    this.#announced = playground;
    fire(this.#host, "playground-bind", { playground: playground ?? null });
  }

  /** Draws the pane (and its toolbar, with `controls`) again from the model. */
  #redraw(): void {
    const pg = this.#bound;
    const pane = this.#pane;
    if (!pg || !pane || !this.#root) return;
    const spoken = this.#messages.attrs();
    set(pane.root, "lang", spoken.lang);
    set(pane.root, "dir", spoken.dir);
    pane.update();
    // The toolbar is a module of its own, loaded when the output has one.
    if (
      this.#host.hasAttribute("controls") &&
      !this.#toolbar &&
      !this.#toolbarLoading &&
      pg.outputs.some((o) => o.id === this.#boundOutput)
    ) {
      this.#toolbarLoading = true;
      void import("../view/pane-toolbar.ts").then(
        (m) => {
          this.#toolbarLoading = false;
          if (this.#pane !== pane) return;
          this.#toolbar = m.createPaneToolbar(pg, this.#boundOutput, () =>
            this.#messages.translator(),
          );
          pane.root.prepend(this.#toolbar.node);
        },
        () => {
          this.#toolbarLoading = false;
        },
      );
    }
    this.#toolbar?.update();
  }

  #sync(): void {
    const target = this.#bound;
    if (!target) {
      setStates(this.#states, []);
      return;
    }
    const snapshot = target.output(this.#boundOutput);
    const wanted = ["bound", snapshot.status];
    if (target.state.stale.includes(this.#boundOutput)) wanted.push("stale");
    if (target.isLive(this.#boundOutput) === false && snapshot.items.length > 0)
      wanted.push("seeded");
    setStates(this.#states, wanted);
  }

  #clear(): void {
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
    this.#bound = undefined;
    this.#boundOutput = "";
    this.#boundHow = "";
    this.#host.shadowRoot?.replaceChildren();
    setStates(this.#states, []);
  }

  connected(): void {
    this.#stopWatching ??= watchModels(() => this.#rebind());
    this.#rebind();
  }

  disconnected(): void {
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    this.#clear();
    this.#announce(undefined);
  }

  moved(): void {}

  /** Each attribute but `unstyled` says what the pane shows: it binds again (D139). */
  readonly attributes: AttributeHandlers<Table> = {
    htmlFor: () => this.#rebindConnected(),
    output: () => this.#rebindConnected(),
    compare: () => this.#rebindConnected(),
    layout: () => this.#rebindConnected(),
    controls: () => this.#rebindConnected(),
    chrome: () => this.#rebindConnected(),
    unstyled: () => refreshStyles(),
    load: () => this.#rebindConnected(),
  };

  #rebindConnected(): void {
    if (this.#host.isConnected) this.#rebind();
  }

  get playground(): Model | undefined {
    return this.#bound;
  }

  set playground(value: unknown) {
    this.#explicit = value;
    this.#rebindConnected();
  }

  get messages(): MessageOverrides | undefined {
    return this.#overrides;
  }

  set messages(value: unknown) {
    this.#overrides = messagesOf(value);
    this.#messages.configure({ overrides: this.#overrides, source: this.#bound?.catalog });
  }

  get snapshot(): OutputSnapshot {
    return this.#bound?.output(this.#boundOutput) ?? idleSnapshot(this.#attr("output") ?? "");
  }
}

export type { OutputSnapshot };
export const create: Factory<OutputMembers, Table> = (host, states) => new OutputImpl(host, states);
