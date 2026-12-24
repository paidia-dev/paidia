/**
 * The properties a page owns, in one holder (docs/plan.md D225): what it set, until it sets the
 * property again or changes its attribute. The shell keeps them, so a value lives through the load of
 * the implementation and through every model the element makes, and reads back in one form before and
 * after. A property the page did not set reads the page's markup.
 */
import type { Check } from "./shell.ts";

/** One property of the page's: a row of the spec's `held`. */
export interface HeldRow<V = unknown> {
  /** What the page's markup says, while the property is not set. */
  page: (host: HTMLElement) => V;
  /** What it takes. */
  check: Check;
  /** The one form a value is kept in (default: as given). */
  keep?: (value: never) => V;
  /** Its attribute, where it has one: a change of it takes the property's value away. */
  attribute?: string;
}

/** An element's held properties, by name. */
export type HeldTable = Readonly<Record<string, HeldRow>>;

export class Held<H extends HeldTable> {
  readonly #host: HTMLElement;
  readonly #table: H;
  readonly #set = new Map<string, { value: unknown; over: string | null }>();

  constructor(host: HTMLElement, table: H) {
    this.#host = host;
    this.#table = table;
  }

  /** Whether the page has set it. */
  has(name: keyof H & string): boolean {
    return this.#set.has(name);
  }

  /** What the page set, else what its markup says. */
  get<K extends keyof H & string>(name: K): ReturnType<H[K]["page"]> {
    const held = this.#set.get(name);
    const row = this.#table[name] as HeldRow;
    return (held ? held.value : row.page(this.#host)) as ReturnType<H[K]["page"]>;
  }

  /** The page sets it, to a value that was checked; `null` and `undefined` give its markup back. */
  set(name: keyof H & string, value: unknown): void {
    if (value === null || value === undefined) {
      this.#set.delete(name);
      return;
    }
    const { keep, attribute } = this.#table[name] as HeldRow;
    this.#set.set(name, {
      value: keep ? keep(value as never) : value,
      over: attribute === undefined ? null : this.#host.getAttribute(attribute),
    });
  }

  /** The attribute `name` is now `value`: a property set over another value of it is gone (D90). */
  attributeChanged(name: string, value: string | null): void {
    for (const [property, held] of this.#set)
      if (this.#table[property]?.attribute === name && held.over !== value)
        this.#set.delete(property);
  }
}

/**
 * JSON data as a plain, deeply frozen copy. `structuredClone` refuses a Proxy, which is what a
 * framework's state is (Vue's `reactive`, Svelte's `$state`, a Solid store); JSON reads through it.
 * Frozen, so that a caller who reads the value back cannot change the element's state unseen.
 */
export function plainCopy<T>(value: T): T {
  const freeze = (v: unknown): void => {
    if (typeof v !== "object" || v === null) return;
    for (const inner of Object.values(v)) freeze(inner);
    Object.freeze(v);
  };
  const copy = JSON.parse(JSON.stringify(value)) as T;
  freeze(copy);
  return copy;
}
