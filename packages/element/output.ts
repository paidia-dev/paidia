/**
 * `<paidia-output>`'s implementation (docs/plan.md D40, D69): one
 * output of a playground, wherever it is placed. The playground is the
 * `playground` property (an element or a model), else the `<paidia-playground>`
 * that `for` names in the pane's own root. Loaded by the shell.
 */
import type { MessageOverrides } from "../core/i18n.ts";
import { refreshStyles } from "../core/styles.ts";
import type { Playground as Model } from "../core/facade.ts";
import type { OutputSnapshot } from "../protocol/index.ts";
import { h, set } from "../view/dom.ts";
import { createViewMessages } from "../view/messages.ts";
import type { CompareLayout } from "../view/compare.ts";
import { createPane, type Pane } from "../view/pane.ts";
import type { PaneToolbar } from "../view/pane-toolbar.ts";
import { resolveTarget, watchModels } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates, watchSize } from "./common.ts";
import { idleSnapshot } from "./early.ts";
import type { Factory, Implementation } from "./shell.ts";

class OutputImpl implements Implementation {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  #explicit: unknown;
  #bound: Model | undefined;
  #boundOutput = "";
  /** What the pane compares with, and how (D90): part of what the pane was made for. */
  #boundCompare = "";
  #pane: Pane | undefined;
  #toolbar: PaneToolbar | undefined;
  #stopMessages: (() => void) | undefined;
  #toolbarLoading = false;
  #stopWatching: (() => void) | undefined;
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #attrs = new Map<string, string | null>();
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
    const how = `${compare}|${layout}`;
    if (wanted === this.#bound && output === this.#boundOutput && how === this.#boundCompare)
      return;
    const had = this.#bound;
    this.#clear();
    if (!wanted) {
      if (had) fire(this.#host, "playground-bind", { playground: null });
      return;
    }
    this.#bound = wanted;
    this.#boundOutput = output;
    this.#boundCompare = how;
    const chrome = this.#attr("chrome") === "none" ? "none" : "full";
    const controls = this.#host.hasAttribute("controls");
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
          if (this.#bound === wanted && this.#boundCompare === how) this.#mount(wanted, made);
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
    fire(this.#host, "playground-bind", { playground: wanted });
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
    this.#boundCompare = "";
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
    const had = this.#bound;
    this.#clear();
    if (had) fire(this.#host, "playground-bind", { playground: null });
  }

  moved(): void {}

  attribute(name: string, value: string | null): void {
    if (name === "unstyled") {
      refreshStyles();
      return;
    }
    this.#attrs.set(name, value);
    if (this.#host.isConnected) this.#rebind();
  }

  read(name: string): unknown {
    if (name === "playground") return this.#bound;
    if (name === "messages") return this.#overrides;
    if (name === "snapshot")
      return this.#bound?.output(this.#boundOutput) ?? idleSnapshot(this.#attr("output") ?? "");
    return undefined;
  }

  write(name: string, value: unknown): void {
    if (name === "messages") {
      this.#overrides = messagesOf(value);
      this.#messages.configure({ overrides: this.#overrides, source: this.#bound?.catalog });
      return;
    }
    if (name !== "playground") return;
    this.#explicit = value;
    if (this.#host.isConnected) this.#rebind();
  }

  call(): unknown {
    return undefined;
  }
}

export type { OutputSnapshot };
export const create: Factory = (host, states) => new OutputImpl(host, states);
