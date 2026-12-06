/**
 * The Vue wrapper (docs/plan.md D89), printed from the elements' API:
 * `packages/adapters/vue/generated/components.ts`. One `defineComponent` per
 * element, written with `h()`, so no template compiler runs in the package and
 * a site needs no `isCustomElement` setting. It
 *
 * - renders the element with its attributes (so the server's HTML has them) and the
 *   code as a `<pre><code>` child (the static view, D80), made once from the first value:
 *   the element reads a later change of its children as the site's new text;
 * - sets the properties that are not text (also `setup`, `prelude`, `tests` and
 *   `examples`: no markup of the wrapper's own), and listens to the events, after
 *   mounting (which is also after hydration);
 * - binds the code both ways with `v-model` (`modelValue`, and `defaultValue` when it is
 *   not bound), written to the element when it changes, never over the reader's edits (the
 *   element ignores an echo of a text it reported);
 * - renders each named slot (`#toolbar`, `#run-icon`) in a `<span slot>`;
 * - loads the elements' definition in the browser only.
 *
 * Differences from the React and Preact wrappers (D127): props keep the attributes'
 * names, camelCased (`readonly`, `storageKey`, `for`), because that is how a Vue
 * template spells them; an event `playground-x` is `@x`, and `playground-change` is
 * `@change(value, detail)` beside `update:modelValue`.
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

const lit = (value: string) => JSON.stringify(value);

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The event name a Vue template listens to: `playground-state` is `state`, `playground-change` is `change`. */
export const vueEvent = (event: string): string => event.replace(/^playground-/, "");

const specName = (e: ElementModel) => `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec`;
const propsName = (e: ElementModel) =>
  `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Props`;

/** The Vue type of a prop's runtime declaration. */
const runtimeType = (type: string) =>
  type === "boolean" ? "Boolean" : type === "number" ? "Number" : "String";

/**
 * A prop's declaration: only a Boolean needs a default (without one, Vue turns a missing prop
 * into false); the others are their constructor, which keeps the module small.
 */
const declared = (type: string): string =>
  type === "Boolean" ? "{ type: Boolean, default: undefined }" : type;

function propsOf(e: ElementModel): string {
  const lines: string[] = [];
  const add = (name: string, doc: string, declaration: string) =>
    lines.push(`    /** ${oneLine(doc)} */`, `    ${name}: ${declaration},`);
  for (const a of e.attributes)
    add(camel(a.attribute), a.description, declared(runtimeType(a.type)));
  if (hasCode(e)) {
    add(
      "modelValue",
      "The program, for `v-model`: the element shows it and `update:modelValue` hears the reader's edits; the reader's text stays (the element ignores a text it reported). The server's HTML has it as the static view.",
      "String",
    );
    add("defaultValue", "The program the editor starts with, not bound.", "String");
  }
  for (const p of e.properties)
    add(p.prop, p.description, `null as unknown as PropType<${p.type}>`);
  for (const name of ["id", "title", "lang", "dir"])
    add(
      name,
      `The element's \`${name}\`.`,
      name === "dir" ? 'String as PropType<"ltr" | "rtl" | "auto">' : "String",
    );
  add("hidden", "The element's `hidden`.", "{ type: Boolean, default: undefined }");
  return lines.join("\n");
}

function emitsOf(e: ElementModel): string {
  return e.events
    .map((v) =>
      v.event === "playground-change"
        ? `    ${lit("change")}: (_value: string, _detail: ${v.detail}) => true,\n    ${lit("update:modelValue")}: (_value: string) => true,`
        : `    ${lit(vueEvent(v.event))}: (_detail: ${v.detail}, _event: CustomEvent<${v.detail}>) => true,`,
    )
    .join("\n");
}

function spec(e: ElementModel): string {
  const words = (list: string[]) => lit(list.join(" "));
  return `const ${propsName(e)} = {
${propsOf(e)}
};

const ${specName(e)} = /* @__PURE__ */ expand({
  tag: ${lit(e.tag)},
  properties: ${words(e.properties.map((p) => p.prop))},
  slots: ${words(e.slots.map((s) => s.name))},
  events: ${words(e.events.map((v) => vueEvent(v.event)))},
  value: ${hasCode(e)},
}, ${propsName(e)});
`;
}

/** The slots' types: the default is the static view, and one per named slot. */
const slotTypes = (e: ElementModel): string =>
  [
    "    /** The static view, for a server's markup with colours: a `<pre><code>`. Replaces the one `modelValue` renders. */\n    default?: () => VNode[];",
    ...e.slots.map(
      (s) => `    /** ${oneLine(s.description)} */\n    ${lit(s.name)}?: () => VNode[];`,
    ),
  ].join("\n");

function component(e: ElementModel): string {
  return `/** <${e.tag}>. ${oneLine(e.summary)} */
export const ${e.component} = defineComponent({
  name: ${lit(e.component)},
  inheritAttrs: false,
  props: ${propsName(e)},
  emits: {
${emitsOf(e)}
  },
  slots: Object as SlotsType<{
${slotTypes(e)}
  }>,
  setup(props, { attrs, emit, expose, slots }) {
    return useHost(${specName(e)}, props, attrs, emit, expose, slots);
  },
});
`;
}

const RUNTIME = `
interface Spec {
  tag: string;
  /** prop name to attribute name */
  attributes: Readonly<Record<string, string>>;
  booleans: readonly string[];
  /** Props set as properties: values that are not text. */
  properties: readonly string[];
  /** The named slots. */
  slots: readonly string[];
  /** Emitted event to DOM event. */
  events: Readonly<Record<string, string>>;
  /** What an event would have told, for a state reached before the listener was there. */
  replay: Readonly<Record<string, (el: any) => unknown>>;
  /** The element has \`value\`: props \`modelValue\` and \`defaultValue\`. */
  value: boolean;
}

/** An element's wiring as short strings: attribute, property, slot and event names, spaced. */
interface Compact {
  tag: string;
  properties: string;
  slots: string;
  events: string;
  value: boolean;
}

const words = (list: string): string[] => (list ? list.split(" ") : []);

/** What an event would have told, for a state reached before the listener was there. */
const REPLAY: Record<string, (el: any) => unknown> = {
  state: (el) => el.state,
  diagnostics: (el) => ({ diagnostics: el.diagnostics }),
};

/** The props that are not attributes of the element. */
const NOT_ATTRIBUTES = new Set(["modelValue", "defaultValue", "id", "title", "lang", "dir", "hidden"]);
const hyphenate = (name: string): string => name.replace(/[A-Z]/g, (c) => \`-\${c.toLowerCase()}\`);

/** The wiring from the short strings and the component's declared props (their names are the attributes'). */
function expand(c: Compact, declared: Record<string, unknown>): Spec {
  const events = words(c.events);
  const props = Object.keys(declared).filter((k) => !NOT_ATTRIBUTES.has(k) && !c.properties.split(" ").includes(k));
  return {
    tag: c.tag,
    attributes: Object.fromEntries(props.map((k) => [k, hyphenate(k)])),
    booleans: props.filter((k) => (declared[k] as { type?: unknown } | null)?.type === Boolean),
    properties: words(c.properties),
    slots: words(c.slots),
    events: Object.fromEntries(events.map((n) => [n, \`playground-\${n}\`])),
    replay: Object.fromEntries(events.filter((n) => n in REPLAY).map((n) => [n, REPLAY[n]])),
    value: c.value,
  } as Spec;
}

let defined: Promise<unknown> | undefined;

/**
 * Loads the elements' definition, in the browser only; a wrapper calls it, so a
 * page need not import \`paidia/element/define\`. Resolves when they are defined.
 */
export function defineElements(): Promise<void> {
  if (typeof customElements === "undefined") return Promise.resolve();
  defined ??= import("paidia/element/define");
  return defined.then(() => undefined);
}

/** Equal by identity, or two plain objects or arrays of equal JSON: an inline \`:messages="{ … }"\` is not a change. */
const plain = (v: unknown): boolean =>
  typeof v === "object" && v !== null && [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(v));
function same(a: unknown, b: unknown): boolean {
  try {
    return Object.is(a, b) || (plain(a) && plain(b) && JSON.stringify(a) === JSON.stringify(b));
  } catch {
    return false;
  }
}

/**
 * Renders one element and wires it: the attributes as attributes; properties
 * and listeners after mounting (which follows hydration, and is before or after
 * the element is defined: the element takes over a property set on it before
 * that). Returns the render function; \`element\` is exposed. The static view is made once, from
 * the first value: the element reads a later change of its children as the site's new text.
 */
function useHost(
  spec: Spec,
  props: Record<string, any>,
  attrs: Record<string, unknown>,
  emit: (event: any, ...args: any[]) => void,
  expose: (exposed: Record<string, unknown>) => void,
  slots: Readonly<Record<string, ((...args: any[]) => VNode[]) | undefined>>,
): () => VNode {
  const element = shallowRef<any>(null);
  // The views a site registered (itemView, controlView) are teleported by this component.
  const portals = newPortals();
  let release = (): void => {};
  const first: string | undefined = props["modelValue"] ?? props["defaultValue"];
  const language: string | undefined = props["language"];
  // What the element has been given: the first value is already its text.
  const applied: Record<string, unknown> = spec.value ? { value: first } : {};
  expose({ element });
  let off: (() => void)[] = [];
  onMounted(() => {
    void defineElements();
    const el = element.value;
    release = adopt(el, portals);
    if (!el) return;
    off = Object.entries(spec.events).map(([name, type]) => {
      const listener = (event: Event) => {
        const detail = (event as CustomEvent).detail;
        if (name === "change") {
          // The page's own write is not an edit to report.
          if (detail?.by === "host") return;
          emit("update:modelValue", detail.value);
          emit("change", detail.value, detail);
        } else emit(name, detail, event);
      };
      el.addEventListener(type, listener);
      return () => el.removeEventListener(type, listener);
    });
    // A model that made its state before the listeners were there: say it once.
    if (el.playground !== undefined)
      for (const [name, read] of Object.entries(spec.replay)) {
        const detail = read(el);
        emit(name, detail, new CustomEvent(spec.events[name] ?? "", { detail }));
      }
  });
  onBeforeUnmount(() => {
    for (const stop of off) stop();
    off = [];
    release();
  });
  // Properties, and the value: written when the prop changed, never over what the reader typed.
  watchPostEffect(() => {
    const el = element.value;
    const values = spec.properties.map((name) => props[name]);
    const value = spec.value ? props["modelValue"] : undefined;
    if (!el) return;
    spec.properties.forEach((name, i) => {
      const next = values[i];
      if (next === undefined || same(applied[name], next)) return;
      applied[name] = next;
      el[name] = next;
    });
    if (value !== undefined && !Object.is(applied["value"], value)) {
      applied["value"] = value;
      el.value = value;
    }
  });
  return () => {
    const attributes: Record<string, unknown> = { ref: element };
    for (const [prop, attribute] of Object.entries(spec.attributes)) {
      const value = props[prop];
      if (value === undefined || value === null || value === false) continue;
      attributes[attribute] = spec.booleans.includes(prop) ? "" : String(value);
    }
    for (const name of ["id", "title", "lang", "dir"]) if (props[name] !== undefined) attributes[name] = props[name];
    if (props["hidden"]) attributes["hidden"] = "";
    // \`class\`, \`data-*\`, \`aria-*\` and the page's listeners; \`style\` is the page's policy to refuse.
    for (const [name, value] of Object.entries(attrs)) if (name !== "style") attributes[name] = value;
    const view = slots["default"]
      ? slots["default"]()
      : spec.value && first !== undefined
        ? [h("pre", null, [h("code", language ? { class: \`language-\${language}\` } : null, first + "\\n")])]
        : [];
    // A slot's content goes in an element of its own, which the element's sheet shows with \`display: contents\`.
    const named = spec.slots.flatMap((slot) => {
      const content = slots[slot];
      return content ? [h("span", { slot }, content())] : [];
    });
    return h(spec.tag, attributes, [...view, ...named, ...drawPortals(portals)]);
  };
}
`;

export function vueComponents(): string {
  const all = elements();
  // Every type comes through the generated interfaces: an adapter imports nothing else of the package.
  const { names } = allImports(all);
  const elementImport = `import type { ${[
    ...all.flatMap((e) => [e.element, `${e.className}EventMap`]),
    ...names,
  ].join(", ")} } from "../../../element/generated/elements.ts";`;
  return `${HEADER("the Vue wrapper of each element")}
import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watchPostEffect } from "vue";
import type { PropType, SlotsType, VNode } from "vue";
import { adopt, drawPortals, newPortals } from "../portals.ts";
${elementImport}
${RUNTIME}
${all.map((e) => `${spec(e)}\n${component(e)}`).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
