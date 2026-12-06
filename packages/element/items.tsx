/**
 * `<paidia-items>`'s implementation (docs/plan.md D65, D69): items a
 * page holds, drawn as a pane draws them. Given a snapshot (an `ItemsDetail`
 * or a stored one) or plain items; its buttons act only while the snapshot is
 * live in the bound playground. Loaded by the shell.
 */
import { render } from "@solidjs/web";
import { createSignal } from "solid-js";
import type { MessageOverrides } from "../core/i18n.ts";
import type { Playground as Model } from "../core/facade.ts";
import { refreshStyles } from "../core/styles.ts";
import type { ItemsDetail, OutputSnapshot } from "../protocol/index.ts";
import { trackPlayground } from "../solid/create-playground.ts";
import { PlaygroundItems } from "../solid/PlaygroundItems.tsx";
import { resolveTarget, watchModels } from "./bind.ts";
import { adoptElementStyles, fire, messagesOf, setStates, watchSize } from "./common.ts";
import type { Factory, Implementation } from "./shell.ts";

type Shown = OutputSnapshot | ItemsDetail;

class ItemsImpl implements Implementation {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  #explicit: unknown;
  #bound: Model | undefined;
  #unmount: (() => void) | undefined;
  #stopWatching: (() => void) | undefined;
  #stopSize: (() => void) | undefined;
  #off: (() => void) | undefined;
  #live = false;
  readonly #snapshot = createSignal<Shown | undefined>(undefined);
  readonly #items = createSignal<readonly unknown[] | undefined>(undefined);
  readonly #messages = createSignal<MessageOverrides | undefined>(undefined);
  readonly #props = createSignal({ output: "", chrome: "full", readonly: false, language: "", base: "" });

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    this.#host = host;
    this.#states = states;
  }

  #readProps(): void {
    const h = this.#host;
    this.#props[1]({
      output: h.getAttribute("output") ?? "",
      chrome: h.getAttribute("chrome") ?? "full",
      readonly: h.hasAttribute("readonly"),
      language: h.getAttribute("language") ?? "",
      base: h.getAttribute("base") ?? "",
    });
  }

  #rebind(): void {
    const target = resolveTarget(this.#host, this.#explicit, this.#host.getAttribute("for"));
    if (target === this.#bound && this.#unmount) return;
    const had = this.#bound;
    this.#bound = target;
    this.#off?.();
    this.#off = target?.subscribe(() => this.#sync());
    this.#remount();
    this.#sync();
    if (target !== had) fire(this.#host, "playground-bind", { playground: target ?? null });
  }

  #remount(): void {
    this.#unmount?.();
    this.#stopSize?.();
    const root = this.#host.shadowRoot ?? this.#host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.#host);
    const mount = document.createElement("div");
    root.replaceChildren(mount);
    const target = this.#bound;
    this.#unmount = render(() => {
      const pg = target ? trackPlayground(target) : undefined;
      const p = this.#props[0];
      return (
        <PlaygroundItems
          snapshot={this.#snapshot[0]()}
          items={this.#items[0]()}
          playground={pg}
          output={p().output || undefined}
          readonly={p().readonly}
          language={p().language || undefined}
          messages={this.#messages[0]()}
          base={p().base || undefined}
          chrome={p().chrome === "none" ? "none" : "full"}
          onBound={(live) => {
            this.#live = live;
            this.#sync();
          }}
        />
      );
    }, mount);
    this.#stopSize = watchSize(this.#host, mount);
  }

  #sync(): void {
    const snapshot = this.#snapshot[0]();
    const items = this.#items[0]();
    const wanted: string[] = [];
    if (!snapshot && !(items && items.length > 0)) wanted.push("empty");
    if (this.#bound) wanted.push("bound");
    if (this.#live) wanted.push("live");
    if (this.#bound && snapshot && this.#bound.isStale(snapshot)) wanted.push("stale");
    setStates(this.#states, wanted);
  }

  connected(): void {
    this.#readProps();
    this.#stopWatching ??= watchModels(() => this.#rebind());
    if (!this.#unmount) this.#remount();
    this.#rebind();
    this.#sync();
  }

  disconnected(): void {
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    this.#unmount?.();
    this.#unmount = undefined;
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

  attribute(name: string): void {
    if (name === "unstyled") {
      refreshStyles();
      return;
    }
    this.#readProps();
    if (this.#host.isConnected) this.#rebind();
    this.#sync();
  }

  read(name: string): unknown {
    if (name === "playground") return this.#bound;
    if (name === "snapshot") return this.#snapshot[0]();
    if (name === "messages") return this.#messages[0]();
    if (name === "items") {
      const snapshot = this.#snapshot[0]();
      return [...(snapshot?.items ?? this.#items[0]() ?? [])];
    }
    return undefined;
  }

  write(name: string, value: unknown): void {
    if (name === "playground") {
      this.#explicit = value;
      if (this.#host.isConnected) this.#rebind();
    } else if (name === "messages") {
      this.#messages[1](messagesOf(value));
    } else if (name === "snapshot") {
      this.#items[1](undefined);
      this.#snapshot[1](value === null || value === undefined ? undefined : (value as Shown));
    } else if (name === "items") {
      this.#snapshot[1](undefined);
      this.#items[1](Array.isArray(value) ? value : undefined);
    }
    this.#sync();
  }

  call(): unknown {
    return undefined;
  }
}

export const create: Factory = (host, states) => new ItemsImpl(host, states);
