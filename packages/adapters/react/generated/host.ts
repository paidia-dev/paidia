"use client";
// SPDX-License-Identifier: MIT OR Apache-2.0
// A copy of `packages/adapters/shared/host.ts`. Do not edit: `node packages/adapters/gen/write.ts --write`.
/**
 * What a wrapper of every framework does with its element in the browser (docs/plan.md D87, D219):
 * loads the elements, listens to the element, gives it its properties and its code, and tells the
 * component of each change of the code that is not the component's own. The framework's part, when
 * each of these happens, is in `<framework>/host.ts`.
 *
 * A framework package can import only its own files and `@paidia/core`, so `gen/` puts a copy of
 * this file in each, `<framework>/generated/host.ts`.
 */
import type {
  PaidiaPlaygroundElement,
  PaidiaPlaygroundEventMap,
  PlaygroundModel,
} from "@paidia/core/element";

/** An element's wiring, named by its component's props `P`: a name they lack does not compile. */
export interface Wiring<P = Record<string, unknown>> {
  readonly tag: string;
  /** Prop to attribute. */
  readonly attributes: { readonly [K in keyof P]?: string };
  /** The props that are boolean attributes. */
  readonly booleans: readonly (keyof P)[];
  /** Those of them that a language may say too (D259): a `false` that the page gives is written, against the language. */
  readonly byLanguage?: readonly (keyof P)[];
  /** The props that are a flag with words, each with all its words. */
  readonly flags: { readonly [K in keyof P]?: string };
  /** Props set as properties: values that are not text. */
  readonly properties: readonly (keyof P)[];
  /** Props that are an attribute's text, or an object for the property of the same name. */
  readonly objects: readonly (keyof P)[];
  /** What the component calls or emits, to the DOM event that it hears. */
  readonly events: Readonly<Record<string, string>>;
  /** The prop with the program, two ways; `defaultValue` is beside it. None: the element has no program. */
  readonly value?: keyof P;
}

/** Props by name, as the runtime reads them: the wiring says which there are. */
export type Props = Readonly<Record<string, unknown>>;

/** What a change of the code tells: the element's own detail. */
export type Change = PaidiaPlaygroundEventMap["playground-change"]["detail"];

let defined: Promise<unknown> | undefined;

/**
 * Loads the elements' definition, in the browser only; a component calls it, so a page need not
 * import `@paidia/core/element/define`. Resolves when they are defined.
 */
export function defineElements(): Promise<void> {
  if (typeof customElements === "undefined") return Promise.resolve();
  defined ??= import("@paidia/core/element/define");
  return defined.then(() => undefined);
}

/** A prop's value as its attribute's text, a list's words joined; undefined for none, and for an object. */
export function attributeOf(value: unknown): string | undefined {
  if (value === undefined || value === null || value === false) return undefined;
  if (Array.isArray(value) && value.every((word) => typeof word !== "object"))
    return value.join(" ");
  return typeof value === "object" ? undefined : String(value);
}

/**
 * A flag's value as its attribute's text: `true`, and `""` as the attribute alone gives it, are `all`
 * its words, and an empty list is none. A framework writes the text to the element's property or to
 * its attribute, as it finds the element: `""` is none to the one and every word to the other, and
 * the words say the same to both.
 */
export const flagOf = (all: string, value: unknown): string | undefined =>
  value === true || value === "" ? all : attributeOf(value) || undefined;

/** The text of the attribute that `prop` is; undefined for none, and for an object. */
export function textOf(spec: Wiring, props: Props, prop: string): string | undefined {
  const { [prop]: given } = props;
  if (given === false && spec.byLanguage?.includes(prop)) return "false";
  const all = spec.flags[prop];
  return all === undefined ? attributeOf(given) : flagOf(all, given);
}

/**
 * What the framework is given for the attribute that `prop` is: its text. A flag that is on is `on`, what the framework
 * makes an empty attribute of and a property's `true`.
 */
export function renderedOf<F extends string | true>(
  spec: Wiring,
  props: Props,
  prop: string,
  on: F,
): string | F | undefined {
  const text = textOf(spec, props, prop);
  if (text === undefined || !spec.booleans.includes(prop)) return text;
  return text === "false" && spec.byLanguage?.includes(prop) ? text : on;
}

/** The attributes the component renders, by name. */
export function attributesOf<F extends string | true>(
  spec: Wiring,
  props: Props,
  on: F,
): Record<string, string | F> {
  const given: Record<string, string | F> = {};
  for (const [prop, attribute] of Object.entries(spec.attributes)) {
    const rendered = renderedOf(spec, props, prop, on);
    if (attribute !== undefined && rendered !== undefined) given[attribute] = rendered;
  }
  return given;
}

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" &&
  v !== null &&
  [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(v));

/** Equal by identity, or two plain objects or lists of equal members: an inline `messages={{ … }}` is not a change. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!plain(a) || !plain(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length &&
    names.every((name) => Object.hasOwn(b, name) && same(a[name], b[name]))
  );
}

/**
 * The props, with the plain objects and lists among the properties copied to their leaves. A framework whose state is a
 * proxy (Vue, Svelte, Solid) then knows that they were read whole: a change within one (`args.run.seed = 8`) reaches the
 * element like a new object, and what the element was given before stays to compare with. All else stays itself: a
 * function, an editor's extension, an element.
 */
export function whole(spec: Wiring, props: Props): Props {
  const copy = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(copy)
      : plain(value)
        ? Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, copy(inner)]))
        : value;
  const read: Record<string, unknown> = { ...props };
  for (const name of [...spec.properties, ...spec.objects])
    if (name in read) read[name] = copy(read[name]);
  return read;
}

/** A listener for an event of `el` itself: one of an element within it passes by. */
function listen(el: Element, type: string, heard: (event: Event) => void): () => void {
  const own = (event: Event) => {
    if (event.target === el) heard(event);
  };
  el.addEventListener(type, own);
  return () => el.removeEventListener(type, own);
}

/** Tells the model of a playground element, now if there is one and whenever it changes; returns what stops it. */
export function follow(
  el: PaidiaPlaygroundElement,
  tell: (model: PlaygroundModel | undefined) => void,
): () => void {
  if (el.playground) tell(el.playground);
  return listen(el, "playground-bind", (event) => tell((event as CustomEvent).detail.playground));
}

/**
 * What a hook reads of a model: `select()`, typed by the model's snapshot `S`. Every model has it:
 * an element's and `createPlayground()`'s give a `PlaygroundSnapshot`, `createModel()`'s the core's
 * keys, and each feature's as optional.
 */
export interface Selectable<S> {
  select<T>(pick: (snapshot: S) => T): { get(): T; subscribe(listener: () => void): () => void };
}

/**
 * The part `pick` gives of the model as it is now, or `kept`, what it gave before, where the two are
 * equal; without a `pick`, the snapshot.
 */
export function read<T, S>(
  playground: Selectable<S>,
  pick: ((snapshot: S) => T) | undefined,
  kept?: T | S,
): T | S {
  if (!pick) return playground.select((snapshot) => snapshot).get();
  // `select()` keeps the object it has while the part stays equal: it starts from the one before.
  let first = true;
  const part = playground.select((snapshot) => (first ? (kept as T) : pick(snapshot)));
  first = false;
  return part.get();
}

/** What an event would have told, for a state that was reached before the listener was there. */
const REPLAY: Readonly<Record<string, (model: PlaygroundModel) => unknown>> = {
  "playground-bind": (playground) => ({ playground }),
  "playground-state": (model) => model.state,
  "playground-diagnostics": (model) => ({ diagnostics: model.snapshot.diagnostics }),
};

const lineFeeds = (text: string): string => text.replace(/\r\n?/g, "\n");

/** How long a text that was told counts as one the component may still give back, or alter. */
const ECHO_MS = 1000;

/** The most texts that wait to be given back. */
const ECHOES = 100;

/** The last write to each element that waits for its definition. */
const waiting = new WeakMap<Element, () => void>();

/**
 * Writes to an element now, or once it is defined: `provenance` counts only then, as it is said of the
 * items set before it.
 */
function onceDefined(el: Element, write: () => void): void {
  const tag = el.localName;
  if (customElements.get(tag)) {
    waiting.delete(el);
    // Made from a template and not in the page yet, it is not upgraded, and a property would shadow the class's.
    customElements.upgrade(el);
    write();
    return;
  }
  const first = !waiting.has(el);
  waiting.set(el, write);
  if (first)
    void customElements.whenDefined(tag).then(() => {
      customElements.upgrade(el);
      waiting.get(el)?.();
      waiting.delete(el);
    });
}

/** One element and what its component gives it and hears of it. */
export class Host {
  readonly #el: HTMLElement;
  readonly #spec: Wiring;
  readonly #tell: (name: string, ...given: unknown[]) => void;
  /** The properties the component has given, by name. */
  readonly #given = new Map<string, unknown>();
  /** The attributes the component rendered. */
  #rendered = new Set<string>();
  /** The program as the component last gave it. */
  #value: unknown;
  /** The program as the component knows it: the last text it gave or was told. */
  #known: string | undefined;
  /** The texts told that the component has not given back, the oldest first. */
  #told: { readonly text: string; readonly at: number }[] = [];
  /** When the component was last told of a change. */
  #toldAt = Number.NEGATIVE_INFINITY;
  /** A model came: from the second on, another text than the one known is news. */
  #begun = false;

  /**
   * `props`: those of the first rendering, whose program is in the element's children already.
   * `tell` calls or emits what `spec.events` names; a change of the code with the text first.
   */
  constructor(
    el: Element,
    spec: Wiring,
    props: Props,
    tell: (name: string, ...given: unknown[]) => void,
  ) {
    this.#el = el as HTMLElement;
    this.#spec = spec;
    this.#tell = tell;
    if (spec.value === undefined) return;
    this.#value = props[spec.value] ?? undefined;
    const first = this.#value ?? props["defaultValue"] ?? undefined;
    if (first !== undefined) this.#known = lineFeeds(String(first));
  }

  /** Listens to the element, and tells what happened before; returns what stops it. */
  start(): () => void {
    void defineElements();
    const { events, value } = this.#spec;
    const playground = this.#el as PaidiaPlaygroundElement;
    const offs: (() => void)[] = [];
    if (value !== undefined) {
      let leave = (): void => {};
      const stop = follow(playground, (model) => {
        leave();
        leave = this.#follow(model);
      });
      offs.push(stop, () => leave());
    }
    for (const [name, type] of Object.entries(events))
      offs.push(
        listen(this.#el, type, (event) => {
          if (type === "playground-change") this.#heard((event as CustomEvent<Change>).detail);
          else if (type === "change") this.#tell(name, playground.value, event);
          else this.#tell(name, (event as CustomEvent).detail, event);
        }),
      );
    // A model that was there before the listeners were: say it once. Before its code has loaded an
    // output's `playground` is what the page gave it, which may be an element.
    const model = playground.playground;
    if (typeof model?.select === "function")
      for (const [name, type] of Object.entries(events)) {
        const detail = REPLAY[type]?.(model);
        if (detail !== undefined) this.#tell(name, detail, new CustomEvent(type, { detail }));
      }
    return () => {
      for (const off of offs) off();
    };
  }

  /**
   * Gives the element the properties and the program among `props`, those that changed. A property
   * that was given and is given no longer has its default back, and so has an attribute: Preact
   * leaves an empty one, which can mean something (no toolbar).
   */
  give(props: Props): void {
    const { attributes, byLanguage, properties, objects, value } = this.#spec;
    const rendered = new Set<string>();
    for (const [prop, attribute = ""] of Object.entries(attributes))
      if (textOf(this.#spec, props, prop) !== undefined) rendered.add(attribute);
      else if (this.#rendered.has(attribute)) {
        this.#el.removeAttribute(attribute);
        // Vue writes `false` to the property of a flag that is gone, which would stand against the language.
        if (byLanguage?.includes(prop)) this.#write(attribute, undefined);
      }
    this.#rendered = rendered;
    const write = () => {
      let written = false;
      for (const name of properties) {
        // `provenance` is said of the items set with it (D225): written after them, again with new ones.
        if (name === "provenance") this.#set(name, props[name], written);
        else written = this.#set(name, props[name]) || written;
      }
    };
    if (properties.includes("provenance")) onceDefined(this.#el, write);
    else write();
    for (const name of objects) {
      const text = attributeOf(props[name]);
      if (text === undefined) this.#set(name, props[name]);
      // The attribute has the text; the property held an object, which wins over it.
      else if (this.#given.delete(name)) this.#write(name, text);
    }
    if (value !== undefined) this.#take(props[value] ?? undefined);
  }

  /**
   * The component's binding took `text`, which it was just told, at once: giving that is no news,
   * and nothing waits to be given back.
   */
  held(text: string): void {
    this.#value = text;
    this.#told = [];
  }

  #write(name: string, value: unknown): void {
    (this.#el as unknown as Record<string, unknown>)[name] = value;
  }

  /** Writes a property that differs from what was given, or `again`; whether it wrote. */
  #set(name: string, value: unknown, again = false): boolean {
    const next = value ?? undefined;
    if (!again && same(this.#given.get(name), next)) return false;
    if (next === undefined) this.#given.delete(name);
    else this.#given.set(name, next);
    this.#write(name, next);
    return true;
  }

  /**
   * The component gives a program. A framework gives back what it was told, and some later than the
   * reader's next key: such a text, told within the last second, and those told before it, are done
   * with. Any other text is the page's own, and the element takes it.
   */
  #take(value: unknown): void {
    if (Object.is(value, this.#value)) return;
    this.#value = value;
    if (value === undefined) return;
    const text = lineFeeds(String(value));
    const now = performance.now();
    const at = this.#told.findIndex((told) => told.text === text && now - told.at < ECHO_MS);
    if (at >= 0) {
      this.#told.splice(0, at + 1);
      return;
    }
    this.#told = [];
    if (text === this.#known) return;
    this.#known = text;
    const model = (this.#el as PaidiaPlaygroundElement).playground;
    // A foreign document just changed: the text is taken for what the page made of the one it was
    // told (it tidies each, say), not for the page's own, and stays foreign (D115).
    if (model?.provenance === "foreign" && now - this.#toldAt < ECHO_MS)
      model.loadText(text, { provenance: "foreign" });
    else this.#write("value", value);
  }

  /** The element's model came, or another one, or it went. */
  #follow(model: PlaygroundModel | undefined): () => void {
    if (!model) return () => {};
    // The page's own text, where the component gave none, or a static view of its own.
    const mine = (this.#el as PaidiaPlaygroundElement).defaultValue;
    if (this.#known === undefined || (!this.#begun && model.code === mine)) this.#known = mine;
    this.#begun = true;
    // What no event tells of: a stored program, a link's, a script's write, a collaborator's edit.
    const look = () => {
      const { code } = model;
      const was = this.#known ?? "";
      if (code === was) return;
      this.#heard({
        changes: [{ from: 0, to: was.length, insert: code }],
        code,
        by: model.provenance === "site" ? "site" : "foreign",
      });
    };
    look();
    return model.subscribe(look);
  }

  /** The code changed: told, unless the component gave it. */
  #heard(detail: Change): void {
    const text = detail.code;
    if (text === this.#known) return;
    this.#known = text;
    this.#toldAt = performance.now();
    if (this.#value !== undefined) {
      this.#told.push({ text, at: this.#toldAt });
      if (this.#told.length > ECHOES) this.#told.shift();
    }
    for (const [name, type] of Object.entries(this.#spec.events))
      if (type === "playground-change") this.#tell(name, text, detail);
  }
}
