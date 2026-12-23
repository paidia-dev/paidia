/**
 * The Solid wrapper (docs/plan.md D127), printed from the elements' API:
 * `packages/adapters/solid/generated/components.ts`. Solid 2. One component per element, written
 * with `Dynamic` and no JSX, so the file is plain JavaScript once `tsc` has compiled it and a
 * site needs no Solid compiler plugin for it (its own JSX still does). It
 *
 * - renders the element with its attributes (so the server's HTML has them) and the code as a
 *   `<pre><code>` child (the static view, D80), made once from the first value: the element
 *   reads a later change of its children as the site's new text;
 * - sets the properties that are not text (also `setup`, `prelude`, `tests`, `stdin`,
 *   `solution`, `afterCode` and `examples`: no markup of the wrapper's own) and the listeners from the
 *   element, in effects: Solid 2 has no `prop:` or `on:` namespace;
 * - binds the code both ways: `value` (or `defaultValue`) and `onChange(value, detail)`, written
 *   to the element when the prop changes, never over the reader's edits (the element ignores an
 *   echo of a text it reported);
 * - renders each named slot as a prop, in a `<span slot>`;
 * - loads the elements' definition in the browser, never while rendering on a server.
 *
 * The hand-written parts are the two primitives over the model (`state.ts`).
 */
import { HEADER } from "./element-types.ts";
import {
  allImports,
  type ElementModel,
  elements,
  hasCode,
  literal,
  oneLine,
  WIRING_RUNTIME,
  wiring,
} from "./model.ts";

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
  return `export interface ${e.component}Props extends HostProps {\n${lines.join("\n")}\n  /** The element, once rendered. */\n  ref?: (element: ${e.element}) => void;\n  /** ${hasCode(e) ? "The static view: a `<pre><code>`. Replaces the one `value` renders." : "The element's content."} */\n  children?: JSX.Element;\n}\n`;
}

function spec(e: ElementModel): string {
  return `const ${specName(e)} = ${literal(wiring(e))} satisfies Spec<${e.component}Props>;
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

${WIRING_RUNTIME}
let defined: Promise<unknown> | undefined;

/**
 * Loads the elements' definition, in the browser only; a wrapper calls it, so a
 * page need not import \`@paidia/core/element/define\`. Resolves when they are defined.
 */
export function defineElements(): Promise<void> {
  if (typeof customElements === "undefined") return Promise.resolve();
  defined ??= import("@paidia/core/element/define");
  return defined.then(() => undefined);
}

/** Equal by identity, or two plain objects or arrays of equal JSON: an inline \`messages={{ … }}\` is not a change. */
const plain = (v: unknown): boolean =>
  typeof v === "object" && v !== null && [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(v));
function same(a: unknown, b: unknown): boolean {
  try {
    return Object.is(a, b) || (plain(a) && plain(b) && JSON.stringify(a) === JSON.stringify(b));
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
  // The views a site registered (itemView, controlView) are drawn into their hosts, each in a root
  // under this component's owner, so the app's contexts reach them.
  const owner = getOwner();
  const roots = new Map<Element, () => void>();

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
    const release = adopt(el, {
      add: (entry) => {
        roots.get(entry.host)?.();
        roots.set(
          entry.host,
          runWithOwner(owner, () =>
            createRoot((dispose) => {
              insert(entry.host, entry.render);
              return dispose;
            }),
          ) as () => void,
        );
      },
      remove: (at) => {
        roots.get(at)?.();
        roots.delete(at);
      },
    });
    given["value"] ??= first();
    const offs = Object.entries(spec.events).map(([prop, type = ""]) => {
      const listener = (event: Event) => {
        const handler = props[prop];
        if (typeof handler !== "function") return;
        const detail = (event as CustomEvent).detail;
        if (type === "playground-change") {
          // Only the reader's edits: not the site's own writes, nor text from elsewhere (D192).
          if (detail?.by === "reader") {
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
      for (const [prop, read] of Object.entries(REPLAY)) {
        const handler = props[prop];
        const type = spec.events[prop];
        if (type !== undefined && typeof handler === "function") {
          const detail = read(el);
          handler(detail, new CustomEvent(type, { detail }));
        }
      }
    return () => {
      for (const off of offs) off();
      release();
      for (const dispose of roots.values()) dispose();
      roots.clear();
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
    if (attribute !== undefined)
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
                      children: first() + "\\n",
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

/**
 * Solid 2's JSX spells `readonly` and `for` as the attributes are (and `class`), not as the DOM
 * properties React's do (`readOnly`, `htmlFor`): the props follow it (D127). Every other prop
 * is the attribute in camel case.
 */
export const SOLID_SPELLING = new Set(["readonly", "for"]);

function solidElements(): ElementModel[] {
  return elements().map((e) => ({
    ...e,
    attributes: e.attributes.map((a) =>
      SOLID_SPELLING.has(a.attribute) ? { ...a, prop: a.attribute } : a,
    ),
  }));
}

export function solidComponents(): string {
  const all = solidElements();
  // Every type comes through the generated interfaces: an adapter imports nothing else of the package.
  const { names } = allImports(all);
  const elementImport = `import type { ${[
    ...all.flatMap((e) => [e.element, `${e.className}EventMap`]),
    ...names,
  ].join(", ")} } from "@paidia/core/element";`;
  return `${HEADER("the Solid wrapper of each element")}
import { createComponent, createEffect, createRoot, createSignal, getOwner, onSettled, runWithOwner } from "solid-js";
import { Dynamic, insert, type JSX } from "@solidjs/web";
import { adopt } from "../portals.ts";
${elementImport}
${RUNTIME}
${all.map((e) => `${propsInterface(e)}\n${spec(e)}\n${component(e)}`).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
