/**
 * The React and Preact wrappers (docs/plan.md D87), printed from the elements'
 * API: `packages/adapters/<framework>/generated/components.ts`. A wrapper is
 * one component per element that
 *
 * - renders the element with its attributes (so the server's HTML has them),
 *   and the code as a `<pre><code>` child, the setup, prelude, tests and
 *   examples as `<template>` children: the static view and the element's
 *   inputs, which a crawler and a reader without scripts have;
 * - sets the properties that are not text, and listens to the events, in a
 *   layout effect, so it works while hydrating (React does not set a custom
 *   element's properties or listeners then) and before the element is defined;
 * - keeps `code` controlled when the page gives `code` and `onCodeChange`;
 * - loads the elements' definition in the browser, never while rendering on a
 *   server.
 *
 * The hand-written parts are the hooks (`hooks.ts`) and, for React, the server
 * component `StaticCode` (`server.ts`).
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

export type Framework = "react" | "preact";

const lit = (value: string) => JSON.stringify(value);

function propsInterface(e: ElementModel, fw: Framework): string {
  const lines: string[] = [];
  const doc = (text: string) => `  /** ${oneLine(text)} */`;
  for (const a of e.attributes) lines.push(doc(a.description), `  ${a.prop}?: ${a.type};`);
  if (hasCode(e)) {
    lines.push(
      doc(
        "The program, controlled: the element shows it, and `onCodeChange` hears the reader's edits. The server's HTML has it as the static view.",
      ),
      "  code?: string;",
      doc("The program the editor starts with, not controlled."),
      "  defaultCode?: string;",
    );
  }
  for (const t of e.templates)
    lines.push(
      doc(t.description),
      `  ${t.prop}?: ${t.kind === "examples" ? "readonly ExampleItem[]" : "string"};`,
    );
  for (const p of e.properties) lines.push(doc(p.description), `  ${p.prop}?: ${p.type};`);
  for (const v of e.events) {
    if (v.event === "playground-change")
      lines.push(
        doc(
          "The reader changed the code: the new code, then the event's detail. A write by the page (`code`) does not call it.",
        ),
        `  ${v.prop}?: (code: string, detail: ${v.detail}) => void;`,
      );
    else
      lines.push(
        doc(v.description),
        `  ${v.prop}?: (detail: ${v.detail}, event: CustomEvent<${v.detail}>) => void;`,
      );
  }
  const children = fw === "react" ? "ReactNode" : "ComponentChildren";
  return `export interface ${e.component}Props extends HostProps {\n${lines.join("\n")}\n  /** The static view, for a server component: a \`<pre><code>\`, \`<StaticCode>\`. Replaces the one \`code\` renders. */\n  children?: ${children};\n}\n`;
}

function spec(e: ElementModel): string {
  const attributes = e.attributes.map((a) => `    ${a.prop}: ${lit(a.attribute)},`).join("\n");
  const booleans = e.attributes
    .filter((a) => a.type === "boolean")
    .map((a) => lit(a.prop))
    .join(", ");
  const properties = e.properties.map((p) => lit(p.prop)).join(", ");
  const events = e.events
    .map((v) =>
      v.event === "playground-change"
        ? `    ${v.prop}: { type: ${lit(v.event)}, code: true },`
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
  return `const ${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec: Spec = {
  tag: ${lit(e.tag)},
  attributes: {
${attributes}
  },
  booleans: [${booleans}],
  properties: [${properties}],
  events: {
${events}
  },
  replay: {
${replay}
  },
  code: ${hasCode(e)},
};
`;
}

/** The text of a component: its children, then the call that renders it. */
function component(e: ElementModel, fw: Framework): string {
  const specName = `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec`;
  const children: string[] = [];
  if (hasCode(e))
    children.push(
      "props.children",
      "...(props.children === undefined ? staticView(props.language, code) : [])",
    );
  else children.push("props.children");
  for (const t of e.templates)
    children.push(
      t.kind === "examples"
        ? `...examples(props.${t.prop})`
        : `...template(${lit(t.role)}, props.${t.prop})`,
    );
  const head = hasCode(e)
    ? "  const first = useRef(props.defaultCode);\n  const code = props.code ?? first.current;\n"
    : "";
  const render = `useHost(${specName}, props, ${fw === "react" ? "ref" : "props.ref"}, [${children.join(", ")}])`;
  if (fw === "react")
    return `export const ${e.component}: ForwardRefExoticComponent<
  ${e.component}Props & RefAttributes<${e.element}>
> = forwardRef<${e.element}, ${e.component}Props>(function ${e.component}(props, ref) {
${head}  return ${render};
});
`;
  return `export function ${e.component}(
  props: ${e.component}Props & { ref?: Ref<${e.element}> },
): VNode {
${head}  return ${render};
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
  events: Readonly<Record<string, { type: string; code?: boolean }>>;
  /** What an event would have told, for a state reached before the listener was there. */
  replay: Readonly<Record<string, (el: any) => unknown>>;
  /** The element has \`code\`: props \`code\` and \`defaultCode\`. */
  code: boolean;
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

/** The code as the element's static view: \`<pre><code class="language-x">\`. */
function staticView(language: string | undefined, code: string | undefined): ${fw === "react" ? "ReactNode" : "ComponentChildren"}[] {
  if (code === undefined) return [];
  return [
    createElement(
      "pre",
      null,
      createElement("code", language ? { ${fw === "react" ? "className" : "class"}: \`language-\${language}\` } : null, code),
    ),
  ];
}

/**
 * A \`<template data-role>\` child that holds text, as a text child: no HTML sink. Parsed from
 * the server's HTML the text is the template's content; made on the client it is the
 * template's own child. The element reads either. Hydration leaves the parsed content as it
 * is (the template's own text differs: the warning is suppressed).
 */
function template(role: string, text: string | undefined): ${fw === "react" ? "ReactNode" : "ComponentChildren"}[] {
  if (text === undefined) return [];
  return [createElement("template", { [\`data-\${role}\`]: "", suppressHydrationWarning: true }, text)];
}

function examples(list: readonly { id: string; label: string; code: string }[] | undefined): ${fw === "react" ? "ReactNode" : "ComponentChildren"}[] {
  return (list ?? []).map((x) =>
    createElement(
      "template",
      { "data-example": "", "data-id": x.id, "data-label": x.label, suppressHydrationWarning: true },
      x.code,
    ),
  );
}

/**
 * Renders one element and wires it: the attributes as attributes, properties
 * and listeners in a layout effect (they run after hydration, and before or
 * after the element is defined: the element takes over a property set on it
 * before that).
 */
function useHost(
  spec: Spec,
  props: Record<string, any>,
  forwarded: Ref<any> | undefined,
  children: ${fw === "react" ? "ReactNode" : "ComponentChildren"}[],
): ${fw === "react" ? "ReactElement" : "VNode"} {
  const host = useRef<any>(null);
  const latest = useRef(props);
  const applied = useRef<Record<string, unknown>>({});
  const setHost = useCallback(
    (node: any) => {
      host.current = node;
      if (typeof forwarded === "function") forwarded(node);
      else if (forwarded) (forwarded as { current: unknown }).current = node;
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
    const offs = Object.entries(spec.events).map(([prop, { type, code }]) => {
      const listener = (event: Event) => {
        const handler = latest.current[prop];
        if (typeof handler !== "function") return;
        const detail = (event as CustomEvent).detail;
        if (code) {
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
  // Properties, and the controlled code: written only when they differ.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    for (const name of spec.properties) {
      const value = props[name];
      if (value === undefined || same(applied.current[name], value)) continue;
      applied.current[name] = value;
      el[name] = value;
    }
    if (spec.code && props["code"] !== undefined && el.value !== props["code"]) el.value = props["code"];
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
  return createElement(spec.tag, attributes, ...children);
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
