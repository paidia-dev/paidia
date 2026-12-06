/**
 * The React and Preact wrappers (docs/plan.md D87, D127), printed from the elements'
 * API: `packages/adapters/<framework>/generated/components.ts`. A wrapper is
 * one component per element that
 *
 * - renders the element with its attributes (so the server's HTML has them), and
 *   the code as a `<pre><code>` child, rendered once from the first value: the
 *   static view, which a crawler and a reader without scripts have, and which the
 *   element reads as the site's text, so it never changes after hydration;
 * - sets the properties that are not text (also `setup`, `prelude`, `tests` and
 *   `examples`: no markup of the wrapper's own), and listens to the events, in a layout
 *   effect, so it works while hydrating (React does not set a custom element's
 *   properties or listeners then) and before the element is defined;
 * - binds the code both ways: `value` (or `defaultValue`) and `onChange(value, detail)`,
 *   written to the element when the prop changes, never over the reader's edits (the
 *   element ignores an echo of a text it reported);
 * - renders each named slot as a prop, in a `<span slot>`;
 * - loads the elements' definition in the browser, never while rendering on a server.
 *
 * The hand-written parts are the hooks (`hooks.ts`) and, for React, the server
 * component `StaticCode` (`server.ts`).
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

export type Framework = "react" | "preact";

const lit = (value: string) => JSON.stringify(value);

const node = (fw: Framework) => (fw === "react" ? "ReactNode" : "ComponentChildren");

function propsInterface(e: ElementModel, fw: Framework): string {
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
    lines.push(doc(`Slot \`${s.name}\`. ${s.description}`), `  ${s.prop}?: ${node(fw)};`);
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
  return `export interface ${e.component}Props extends HostProps {\n${lines.join("\n")}\n  /** The static view, for a server component: a \`<pre><code>\`, \`<StaticCode>\`. Replaces the one \`value\` renders. */\n  children?: ${node(fw)};\n}\n`;
}

const specName = (e: ElementModel) => `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec`;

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

/** The text of a component: the call that renders it. */
function component(e: ElementModel, fw: Framework): string {
  const render = `useHost(${specName(e)}, props, ${fw === "react" ? "ref" : "props.ref"})`;
  if (fw === "react")
    return `export const ${e.component}: ForwardRefExoticComponent<
  ${e.component}Props & RefAttributes<${e.element}>
> = forwardRef<${e.element}, ${e.component}Props>(function ${e.component}(props, ref) {
  return ${render};
});
`;
  return `export function ${e.component}(
  props: ${e.component}Props & { ref?: Ref<${e.element}> },
): VNode {
  return ${render};
}
`;
}

const RUNTIME = (fw: Framework) => `
/** The props every element takes. \`style\` is left out: the page's policy refuses a \`style\` attribute. */
export interface HostProps {
  id?: string;
  className?: string;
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

/**
 * Renders one element and wires it: the attributes as attributes, properties
 * and listeners in a layout effect (they run after hydration, and before or
 * after the element is defined: the element takes over a property set on it
 * before that). The static view is made once, from the first value: the element reads a later
 * change of its children as the site's new text.
 */
function useHost(
  spec: Spec,
  props: Record<string, any>,
  forwarded: Ref<any> | undefined,
): ${fw === "react" ? "ReactElement" : "VNode"} {
  const host = useRef<any>(null);
  const latest = useRef(props);
  const first = useRef<{ view: ${node(fw)}; value: string | undefined } | undefined>(undefined);
  if (first.current === undefined) {
    const value: string | undefined = props["value"] ?? props["defaultValue"];
    first.current = {
      value,
      view:
        spec.value && value !== undefined
          ? createElement(
              "pre",
              null,
              createElement(
                "code",
                props["language"] ? { ${fw === "react" ? "className" : "class"}: \`language-\${props["language"]}\` } : null,
                value,
              ),
            )
          : null,
    };
  }
  // What the element has been given: the first value is already its text.
  const applied = useRef<Record<string, unknown>>(spec.value ? { value: first.current.value } : {});
  const setHost = useCallback(
    (el: any) => {
      host.current = el;
      if (typeof forwarded === "function") forwarded(el);
      else if (forwarded) (forwarded as { current: unknown }).current = el;
    },
    [forwarded],
  );
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    void defineElements();
  }, []);
  // Listeners: once per element. Each calls the handler of the latest render.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const offs = Object.entries(spec.events).map(([prop, { type, value }]) => {
      const listener = (event: Event) => {
        const handler = latest.current[prop];
        if (typeof handler !== "function") return;
        const detail = (event as CustomEvent).detail;
        if (value) {
          // The page's own write is not an edit to report.
          if (detail?.by !== "host") handler(detail.value, detail);
        } else handler(detail, event);
      };
      el.addEventListener(type, listener);
      return () => el.removeEventListener(type, listener);
    });
    // A model that made its state before the listeners were there: say it once.
    if (el.playground !== undefined)
      for (const [prop, read] of Object.entries(spec.replay)) {
        const handler = latest.current[prop];
        if (typeof handler === "function") {
          const detail = read(el);
          handler(detail, new CustomEvent(spec.events[prop]?.type ?? "", { detail }));
        }
      }
    return () => {
      for (const off of offs) off();
    };
  }, []);
  // Properties, and the value: written when the prop changed, never over what the reader typed.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    for (const name of spec.properties) {
      const value = props[name];
      if (value === undefined || same(applied.current[name], value)) continue;
      applied.current[name] = value;
      el[name] = value;
    }
    const value = props["value"];
    if (spec.value && value !== undefined && !Object.is(applied.current["value"], value)) {
      applied.current["value"] = value;
      el.value = value;
    }
  });
  const attributes: Record<string, unknown> = { ref: setHost };
  for (const [prop, attribute] of Object.entries(spec.attributes)) {
    const value = props[prop];
    if (value === undefined || value === null || value === false) continue;
    attributes[attribute] = spec.booleans.includes(prop) ? ${fw === "react" ? '""' : "true"} : String(value);
  }
  for (const name of ["id", "title", "lang", "dir", "slot"]) if (props[name] !== undefined) attributes[name] = props[name];
  if (props["className"] !== undefined) attributes["${fw === "react" ? "className" : "class"}"] = props["className"];
  if (props["hidden"]) attributes["hidden"] = ${fw === "react" ? '""' : "true"};
  for (const name of Object.keys(props))
    if (name.startsWith("data-") || name.startsWith("aria-")) attributes[name] = props[name];
  // A slot's content goes in an element of its own, which the element's sheet shows with \`display: contents\`.
  const slots = Object.entries(spec.slots).map(([prop, slot]) =>
    props[prop] === undefined ? null : createElement("span", { slot }, props[prop]),
  );
  return createElement(spec.tag, attributes, props["children"] ?? first.current.view, ...slots);
}
`;

export function wrapperComponents(fw: Framework): string {
  const all = elements();
  // Every type comes through the generated interfaces: an adapter imports nothing else of the package.
  const { names } = allImports(all);
  const elementImport = `import type { ${[
    ...all.flatMap((e) => [e.element, `${e.className}EventMap`]),
    ...names,
  ].join(", ")} } from "../../../element/generated/elements.ts";`;
  const framework =
    fw === "react"
      ? `import { createElement, forwardRef, useCallback, useLayoutEffect, useRef } from "react";
import type { ForwardRefExoticComponent, ReactElement, ReactNode, Ref, RefAttributes } from "react";`
      : `import { createElement } from "preact";
import type { ComponentChildren, Ref, VNode } from "preact";
import { useCallback, useLayoutEffect, useRef } from "preact/hooks";`;
  return `${fw === "react" ? '"use client";\n' : ""}${HEADER(`the ${fw === "react" ? "React" : "Preact"} wrapper of each element`)}
${framework}
${elementImport}
${RUNTIME(fw)}
${all.map((e) => `${propsInterface(e, fw)}\n${spec(e)}\n${component(e, fw)}`).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
