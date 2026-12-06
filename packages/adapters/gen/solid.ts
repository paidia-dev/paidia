/**
 * The Solid wrapper (docs/plan.md D127), printed from the elements' API:
 * `packages/adapters/solid/generated/components.ts`. Solid 2. One component per element, written
 * with `Dynamic` and no JSX, so the file is plain JavaScript once `tsc` has compiled it and a
 * site needs no Solid compiler plugin for it (its own JSX still does). It
 *
 * - renders the element with its attributes (so the server's HTML has them) and the code as a
 *   `<pre><code>` child (the static view, D80), made once from the first value: the element
 *   reads a later change of its children as the site's new text;
 * - sets the properties that are not text (also `setup`, `prelude`, `tests` and `examples`: no
 *   markup of the wrapper's own) and the listeners from the element, in effects: Solid 2 has no
 *   `prop:` or `on:` namespace;
 * - binds the code both ways: `value` (or `defaultValue`) and `onChange(value, detail)`, written
 *   to the element when the prop changes, never over the reader's edits (the element ignores an
 *   echo of a text it reported);
 * - renders each named slot as a prop, in a `<span slot>`;
 * - loads the elements' definition in the browser, never while rendering on a server.
 *
 * The hand-written parts are the two primitives over the model (`state.ts`).
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

const lit = (value: string) => JSON.stringify(value);

const specName = (e: ElementModel) => `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec`;

function propsInterface(e: ElementModel): string {
  const lines: string[] = [];
  const doc = (text: string) => `  /** ${oneLine(text)} */`;
  for (const a of e.attributes) lines.push(doc(a.description), `  ${a.prop}?: ${a.type};`);
  if (hasCode(e)) {
    lines.push(
      doc(
        "The program. The element shows it and `onChange` hears the reader's edits; write them back and the reader's text stays (the element ignores a text it reported). The server's HTML has it as the static view.",
      ),
      "  value?: string;",
      doc("The program the editor starts with, not controlled."),
      "  defaultValue?: string;",
    );
  }
  for (const p of e.properties) lines.push(doc(p.description), `  ${p.prop}?: ${p.type};`);
  for (const s of e.slots)
    lines.push(doc(`Slot \`${s.name}\`. ${s.description}`), `  ${s.prop}?: JSX.Element;`);
  for (const v of e.events) {
    if (v.event === "playground-change")
      lines.push(
        doc(
          "The code changed: the new text, then the event's detail. Called for every change but the wrapper's own writes (`value`).",
        ),
        `  ${v.prop}?: (value: string, detail: ${v.detail}) => void;`,
      );
    else
      lines.push(
        doc(v.description),
        `  ${v.prop}?: (detail: ${v.detail}, event: CustomEvent<${v.detail}>) => void;`,
      );
  }
  return `export interface ${e.component}Props extends HostProps {\n${lines.join("\n")}\n  /** The element, once rendered. */\n  ref?: (element: ${e.element}) => void;\n  /** The static view: a \`<pre><code>\`. Replaces the one \`value\` renders. */\n  children?: JSX.Element;\n}\n`;
}

function spec(e: ElementModel): string {
  const attributes = e.attributes.map((a) => `    ${a.prop}: ${lit(a.attribute)},`).join("\n");
  const booleans = e.attributes
    .filter((a) => a.type === "boolean")
    .map((a) => lit(a.prop))
    .join(", ");
  const properties = e.properties.map((p) => lit(p.prop)).join(", ");
  const slots = e.slots.map((s) => `    ${s.prop}: ${lit(s.name)},`).join("\n");
  const events = e.events
    .map((v) =>
      v.event === "playground-change"
        ? `    ${v.prop}: { type: ${lit(v.event)}, value: true },`
        : `    ${v.prop}: { type: ${lit(v.event)} },`,
    )
    .join("\n");
  const replay = e.events
    .filter((v) => v.event === "playground-state" || v.event === "playground-diagnostics")
    .map((v) =>
      v.event === "playground-state"
        ? `    ${v.prop}: (el) => el.state,`
        : `    ${v.prop}: (el) => ({ diagnostics: el.diagnostics }),`,
    )
    .join("\n");
  return `const ${specName(e)}: Spec = {
  tag: ${lit(e.tag)},
  attributes: {
${attributes}
  },
  booleans: [${booleans}],
  properties: [${properties}],
  slots: {
${slots}
  },
  events: {
${events}
  },
  replay: {
${replay}
  },
  value: ${hasCode(e)},
};
`;
}

function component(e: ElementModel): string {
  return `/** <${e.tag}>. ${oneLine(e.summary)} */
export function ${e.component}(props: ${e.component}Props): JSX.Element {
  return host(${specName(e)}, props);
}
`;
}

const RUNTIME = `
/** The props every element takes. \`style\` is left out: the page's policy refuses a \`style\` attribute. */
export interface HostProps {
  id?: string;
  class?: string;
  hidden?: boolean;
  title?: string;
  lang?: string;
  dir?: "ltr" | "rtl" | "auto";
  slot?: string;
  [data: \`data-\${string}\`]: string | number | boolean | undefined;
  [aria: \`aria-\${string}\`]: string | number | boolean | undefined;
}

interface Spec {
  tag: string;
  /** prop name to attribute name */
  attributes: Readonly<Record<string, string>>;
  booleans: readonly string[];
  /** Props set as properties: values that are not text. */
  properties: readonly string[];
  /** Slot props to slot names. */
  slots: Readonly<Record<string, string>>;
  events: Readonly<Record<string, { type: string; value?: boolean }>>;
  /** What an event would have told, for a state reached before the listener was there. */
  replay: Readonly<Record<string, (el: any) => unknown>>;
  /** The element has \`value\`: props \`value\` and \`defaultValue\`. */
  value: boolean;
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

/** Equal by identity, or two plain objects or arrays of equal JSON: an inline \`messages={{ … }}\` is not a change. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const plain = (v: object) => [Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(v));
  if (!plain(a) || !plain(b)) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** An element made with \`Dynamic\`, which renders on a server and hydrates. */
const make = (component: string, props: Record<string, unknown>): JSX.Element =>
  createComponent(Dynamic, { component, ...props } as never);

/**
 * Renders one element and wires it: the attributes as attributes (read where Solid tracks
 * them), properties and listeners in effects, which run in the browser after hydration, before
 * or after the element is defined (the element takes over a property set on it before that).
 */
function host(spec: Spec, props: Record<string, any>): JSX.Element {
  // The static view is made once, from the first value: seeded, not read again.
  const [first] = createSignal<string | undefined>(() => props["value"] ?? props["defaultValue"]);
  const [language] = createSignal<string | undefined>(() => props["language"]);
  let element: any;
  const given: Record<string, unknown> = {};

  // The value and the properties: written when they changed, never over what the reader typed.
  createEffect(
    () => ({
      value: spec.value ? props["value"] : undefined,
      properties: spec.properties.map((name) => props[name]),
    }),
    ({ value, properties }) => {
      if (!element) return;
      spec.properties.forEach((name, i) => {
        const next = properties[i];
        if (next === undefined || same(given[name], next)) return;
        given[name] = next;
        element[name] = next;
      });
      if (value !== undefined && !Object.is(given["value"], value)) {
        given["value"] = value;
        element.value = value;
      }
    },
  );

  // Listeners: once per element; each calls the handler of the latest render.
  onSettled(() => {
    void defineElements();
    const el = element;
    if (!el) return;
    given["value"] ??= first();
    const offs = Object.entries(spec.events).map(([prop, { type, value }]) => {
      const listener = (event: Event) => {
        const handler = props[prop];
        if (typeof handler !== "function") return;
        const detail = (event as CustomEvent).detail;
        if (value) {
          // The page's own write is not an edit to report.
          if (detail?.by !== "host") {
            given["value"] = detail.value;
            handler(detail.value, detail);
          }
        } else handler(detail, event);
      };
      el.addEventListener(type, listener);
      return () => el.removeEventListener(type, listener);
    });
    // A model that made its state before the listeners were there: say it once.
    if (el.playground !== undefined)
      for (const [prop, read] of Object.entries(spec.replay)) {
        const handler = props[prop];
        if (typeof handler === "function") {
          const detail = read(el);
          handler(detail, new CustomEvent(spec.events[prop]?.type ?? "", { detail }));
        }
      }
    return () => {
      for (const off of offs) off();
    };
  });

  const attributes: Record<string, unknown> = {
    ref: (el: unknown) => {
      element = el;
      const forwarded = props["ref"];
      if (typeof forwarded === "function") forwarded(el);
    },
  };
  for (const [prop, attribute] of Object.entries(spec.attributes))
    Object.defineProperty(attributes, attribute, {
      enumerable: true,
      get: () => {
        const value = props[prop];
        if (value === undefined || value === null || value === false) return undefined;
        return spec.booleans.includes(prop) ? "" : String(value);
      },
    });
  for (const name of ["id", "title", "lang", "dir", "slot", "class"])
    Object.defineProperty(attributes, name, { enumerable: true, get: () => props[name] });
  Object.defineProperty(attributes, "hidden", {
    enumerable: true,
    get: () => (props["hidden"] ? "" : undefined),
  });
  for (const name of Object.keys(props))
    if (name.startsWith("data-") || name.startsWith("aria-"))
      Object.defineProperty(attributes, name, { enumerable: true, get: () => props[name] });
  // The static view, then each slot's content in an element of its own, which the element's sheet
  // shows with \`display: contents\`.
  Object.defineProperty(attributes, "children", {
    enumerable: true,
    get: () => [
      props["children"] ??
        (spec.value
          ? () =>
              first() === undefined
                ? undefined
                : make("pre", {
                    children: make("code", {
                      class: language() ? \`language-\${language()}\` : undefined,
                      children: first(),
                    }),
                  })
          : undefined),
      ...Object.entries(spec.slots).map(
        ([prop, slot]) =>
          () =>
            props[prop] === undefined ? undefined : make("span", { slot, children: props[prop] }),
      ),
    ],
  });
  return make(spec.tag, attributes);
}
`;

export function solidComponents(): string {
  const all = elements();
  // Every type comes through the generated interfaces: an adapter imports nothing else of the package.
  const { names } = allImports(all);
  const elementImport = `import type { ${[
    ...all.flatMap((e) => [e.element, `${e.className}EventMap`]),
    ...names,
  ].join(", ")} } from "../../../element/generated/elements.ts";`;
  return `${HEADER("the Solid wrapper of each element")}
import { createComponent, createEffect, createSignal, onSettled } from "solid-js";
import { Dynamic, type JSX } from "@solidjs/web";
${elementImport}
${RUNTIME}
${all.map((e) => `${propsInterface(e)}\n${spec(e)}\n${component(e)}`).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
