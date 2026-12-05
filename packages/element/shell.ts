/**
 * An element that answers before its chunk is there (docs/plan.md D69). The
 * three elements are defined by `define.js` as these small shells; each loads
 * its implementation (the model, the Solid UI) with its first instance.
 *
 * A shell keeps everything a page may do before then:
 *
 * - attributes and their properties work at once (a property is its attribute);
 * - `queued` members (`mark`, `seed`, `stop`, …) run once the implementation
 *   is there; `waits` members (`run`, `activate`, `hover`, …) return a promise
 *   that waits for it; `early` members answer from what is known (`state` is
 *   `loading`, `outputs` is empty);
 * - a property set before the element was upgraded is taken over by its accessor;
 * - states for CSS go to `ElementInternals.states` (`:state(name)`).
 *
 * The implementation does the rest, and fires the events on the shell.
 */

/** What a chunk gives a shell. */
export interface Implementation {
  /** The element is connected (again): draw. */
  connected(): void;
  /** It was disconnected: detach the editor, and let go of the engine after the grace period. */
  disconnected(): void;
  /** It moved by `moveBefore()`: keep everything. */
  moved(): void;
  attribute(name: string, value: string | null): void;
  /** A member of the element that is not an attribute. */
  read(name: string): unknown;
  write(name: string, value: unknown): void;
  call(name: string, args: readonly unknown[]): unknown;
}

export type Factory = (host: HTMLElement, states: Set<string> | undefined) => Implementation;

export interface ShellSpec {
  tag: string;
  /** Attributes that are observed. */
  attributes: readonly string[];
  /** Properties that are an attribute's value: name, attribute, and whether it is a boolean. */
  reflected: readonly { name: string; attribute: string; boolean?: boolean }[];
  /** Properties the implementation owns, with the value they have before it is there. */
  early: Readonly<Record<string, (host: HTMLElement) => unknown>>;
  /** Those among them a page may set. */
  writable: readonly string[];
  /** Properties whose value is a promise that waits for the implementation (`ready`). */
  lazy?: readonly string[];
  /** Methods that return a promise which waits for the implementation. */
  waits: readonly string[];
  /** Methods with nothing to return: they run when the implementation is there. */
  queued: readonly string[];
  /** Methods that answer at once: from `early` before the implementation, else its own. */
  answers: Readonly<Record<string, (host: HTMLElement, args: readonly unknown[]) => unknown>>;
  /** Loads the chunk. */
  load: () => Promise<Factory>;
}

/** Makes the custom element class for a spec. */
export function makeShell(spec: ShellSpec): CustomElementConstructor {
  const shell = class extends HTMLElement {
    static readonly observedAttributes = spec.attributes;
    #impl: Implementation | undefined;
    #loading: Promise<Implementation> | undefined;
    readonly #queue: ((impl: Implementation) => void)[] = [];
    readonly #states: Set<string> | undefined;
    readonly #pending = new Map<string, unknown>();

    constructor() {
      super();
      const internals =
        typeof this.attachInternals === "function" ? this.attachInternals() : undefined;
      this.#states = (internals as { states?: Set<string> } | undefined)?.states;
      // A property set before the element was upgraded sits on the instance and would shadow its accessor.
      const own = (name: string) => Object.hasOwn(this, name);
      const taken: [string, unknown][] = [];
      for (const name of [
        ...spec.reflected.map((r) => r.name),
        ...spec.writable,
        ...spec.waits,
        ...spec.queued,
        ...Object.keys(spec.answers),
      ])
        if (own(name)) {
          taken.push([name, (this as never)[name]]);
          delete (this as unknown as Record<string, unknown>)[name];
        }
      for (const [name, value] of taken) {
        if (typeof value === "function") continue;
        (this as unknown as Record<string, unknown>)[name] = value;
      }
    }

    #load(): Promise<Implementation> {
      this.#loading ??= spec.load().then((factory) => {
        const impl = factory(this, this.#states);
        this.#impl = impl;
        for (const attribute of spec.attributes) {
          const value = this.getAttribute(attribute);
          if (value !== null) impl.attribute(attribute, value);
        }
        for (const [name, value] of this.#pending) impl.write(name, value);
        this.#pending.clear();
        for (const run of this.#queue.splice(0)) run(impl);
        if (this.isConnected) impl.connected();
        return impl;
      });
      return this.#loading;
    }

    /** What a method of the element does when the implementation is there. */
    #soon<T>(run: (impl: Implementation) => T): Promise<T> {
      return this.#impl ? Promise.resolve(run(this.#impl)) : this.#load().then(run);
    }

    connectedCallback(): void {
      if (this.#impl) this.#impl.connected();
      else void this.#load();
    }

    disconnectedCallback(): void {
      this.#impl?.disconnected();
    }

    /** `moveBefore()` calls this instead of disconnecting and connecting. */
    connectedMoveCallback(): void {
      this.#impl?.moved();
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      this.#impl?.attribute(name, value);
    }

    static {
      // biome-ignore lint/complexity/noThisInStatic: the class being defined
      const proto = this.prototype as unknown as Record<string, unknown>;
      for (const { name, attribute, boolean } of spec.reflected) {
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: HTMLElement) {
            return boolean ? this.hasAttribute(attribute) : (this.getAttribute(attribute) ?? "");
          },
          set(this: HTMLElement, value: unknown) {
            if (boolean) this.toggleAttribute(attribute, Boolean(value));
            else if (value === null || value === undefined) this.removeAttribute(attribute);
            else
              this.setAttribute(attribute, Array.isArray(value) ? value.join(" ") : String(value));
          },
        });
      }
      for (const name of Object.keys(spec.early)) {
        const writable = spec.writable.includes(name);
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: InstanceType<typeof shell>) {
            const impl = this.#impl;
            if (impl) return impl.read(name);
            if (this.#pending.has(name)) return this.#pending.get(name);
            return (spec.early[name] as (host: HTMLElement) => unknown)(this);
          },
          ...(writable
            ? {
                set(this: InstanceType<typeof shell>, value: unknown) {
                  if (this.#impl) this.#impl.write(name, value);
                  else {
                    this.#pending.set(name, value);
                    void this.#load();
                  }
                },
              }
            : {}),
        });
      }
      for (const name of spec.lazy ?? [])
        Object.defineProperty(proto, name, {
          configurable: true,
          get(this: InstanceType<typeof shell>) {
            return this.#soon((impl) => impl.read(name));
          },
        });
      for (const name of spec.waits)
        Object.defineProperty(proto, name, {
          configurable: true,
          writable: true,
          value(this: InstanceType<typeof shell>, ...args: unknown[]) {
            return this.#soon((impl) => impl.call(name, args));
          },
        });
      for (const name of spec.queued)
        Object.defineProperty(proto, name, {
          configurable: true,
          writable: true,
          value(this: InstanceType<typeof shell>, ...args: unknown[]) {
            if (this.#impl) this.#impl.call(name, args);
            else {
              this.#queue.push((impl) => impl.call(name, args));
              void this.#load();
            }
          },
        });
      for (const [name, early] of Object.entries(spec.answers))
        Object.defineProperty(proto, name, {
          configurable: true,
          writable: true,
          value(this: InstanceType<typeof shell>, ...args: unknown[]) {
            if (this.#impl) return this.#impl.call(name, args);
            void this.#load();
            return early(this, args);
          },
        });
    }
  };
  return shell;
}

/** Defines a tag once: a second module copy does not throw. */
export function defineOnce(tag: string, element: CustomElementConstructor): void {
  if (!customElements.get(tag)) customElements.define(tag, element);
}
