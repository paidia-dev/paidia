/**
 * `<paidia-output>`'s implementation (docs/plan.md D40, D69): one
 * output of a playground, wherever it is placed. The playground is the
 * `playground` property (an element or a model), else the `<paidia-playground>`
 * that `for` names in the pane's own root. Loaded by the shell.
 */
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import type { MessageOverrides } from "../core/i18n.ts";
import { refreshStyles } from "../core/styles.ts";
import type { Playground as Model } from "../core/facade.ts";
import type { OutputSnapshot } from "../protocol/index.ts";
import { trackPlayground } from "../solid/create-playground.ts";
import { PlaygroundOutput } from "../solid/PlaygroundOutput.tsx";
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
  #unmount: (() => void) | undefined;
  #stopWatching: (() => void) | undefined;
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #attrs = new Map<string, string | null>();
  readonly #messages = createSignal<MessageOverrides | undefined>(undefined);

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
    const wanted = target && output ? target : undefined;
    if (wanted === this.#bound && output === this.#boundOutput) return;
    const had = this.#bound;
    this.#clear();
    if (!wanted) {
      if (had) fire(this.#host, "playground-bind", { playground: null });
      return;
    }
    this.#bound = wanted;
    this.#boundOutput = output;
    const root = this.#host.shadowRoot ?? this.#host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.#host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    const chrome = this.#attr("chrome") === "none" ? "none" : "full";
    const controls = this.#host.hasAttribute("controls");
    this.#unmount = render(() => {
      const pg = trackPlayground(wanted);
      return (
        <div class="pg pg-pane" part="root">
          <PlaygroundOutput
            playground={pg}
            output={output}
            controls={controls}
            chrome={chrome}
            messages={this.#messages[0]()}
          />
        </div>
      );
    }, mount);
    this.#stopSize = watchSize(this.#host, mount);
    this.#off = wanted.subscribe(() => this.#sync());
    this.#sync();
    fire(this.#host, "playground-bind", { playground: wanted });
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
    this.#unmount?.();
    this.#unmount = undefined;
    this.#stopSize?.();
    this.#stopSize = undefined;
    this.#off?.();
    this.#off = undefined;
    this.#bound = undefined;
    this.#boundOutput = "";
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
    if (name === "messages") return this.#messages[0]();
    if (name === "snapshot")
      return this.#bound?.output(this.#boundOutput) ?? idleSnapshot(this.#attr("output") ?? "");
    return undefined;
  }

  write(name: string, value: unknown): void {
    if (name === "messages") {
      this.#messages[1](messagesOf(value));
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
