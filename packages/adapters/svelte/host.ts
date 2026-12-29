// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a Svelte component of an element runs (docs/plan.md D89, D219): a `Wired` per component. The
 * component's markup renders the attributes, so the server's HTML has them, and the program as the
 * static view, made once from the first value: the element reads a later change of its children as
 * the page's new text. Its effects, which run in the browser only and after hydration, call `start`
 * once the element is there and `give` when a prop changes. Plain TypeScript: no rune, so `tsc`
 * compiles it; a prop read here is tracked where Svelte calls it.
 */
import { type Snippet, untrack } from "svelte";
import { attributesOf, Host, type Props, type Wiring, whole } from "./generated/host.ts";
import { adopt } from "./portals.ts";

/** The wiring of a component whose slots and events are props. */
export interface Spec<P = Record<string, unknown>> extends Wiring<P> {
  /** Slot prop to slot name. */
  readonly slots: { readonly [K in keyof P]?: string };
}

export class Wired {
  /** The static view: the class and the text of its `<code>`; none: the page gave no program. */
  readonly view: { readonly class: string | undefined; readonly text: string } | undefined;
  readonly #spec: Spec;
  readonly #first: Props;
  readonly #contexts: Map<unknown, unknown>;
  /** The props the component handles itself: the element is not given them as they are. */
  readonly #handled: ReadonlySet<string>;
  #host: Host | undefined;

  constructor(spec: Spec, first: object, contexts: Map<unknown, unknown>) {
    this.#spec = spec;
    this.#first = first as Props;
    this.#contexts = contexts;
    this.#handled = new Set([
      ...["defaultValue", "style"],
      ...[spec.attributes, spec.events, spec.slots].flatMap((names) => Object.keys(names)),
      ...spec.properties,
    ]);
    const text = spec.value && (this.#first[spec.value] ?? this.#first["defaultValue"]);
    const { language } = this.#first;
    if (text !== undefined && text !== null)
      this.view = { class: language ? `language-${language}` : undefined, text: `${text}\n` };
  }

  /** The attributes to render: the element's, and what it does not know (`id`, `class`, `onclick`, `data-*`). */
  attributes(props: object): Record<string, unknown> {
    const others = Object.entries(props).filter(([name]) => !this.#handled.has(name));
    return { ...attributesOf(this.#spec, props as Props, true), ...Object.fromEntries(others) };
  }

  /** The slots the page gave content for. */
  slots(props: object): [slot: string, content: Snippet][] {
    return Object.entries(this.#spec.slots).flatMap(([prop, slot = ""]) => {
      const content = (props as Props)[prop];
      return content ? [[slot, content as Snippet]] : [];
    });
  }

  /**
   * Listens to the element; `props` are the handlers' of the moment. `bind` writes a program that
   * changed into the component's binding and returns what that then holds. Returns what stops it.
   */
  start(el: Element, props: () => object, bind?: (text: string) => string | undefined): () => void {
    return untrack(() => {
      const release = adopt(el, this.#contexts);
      this.#host = new Host(el, this.#spec, this.#first, (name, ...told) => {
        // The binding first: a handler reads the value it follows. Where it took the text, what
        // the page gives later is the page's own.
        if (bind && this.#spec.events[name] === "playground-change") {
          const text = String(told[0]);
          if (bind(text) === text) this.#host?.held(text);
        }
        const handler = (props() as Props)[name];
        if (typeof handler === "function") handler(...told);
      });
      const stop = this.#host.start();
      return () => {
        stop();
        release();
      };
    });
  }

  /** Gives the element the properties and the program among `props`; every prop is read, and all within it. */
  give(props: object): void {
    const now = whole(this.#spec, props as Props);
    untrack(() => this.#host?.give(now));
  }
}
