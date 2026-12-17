/**
 * The JSX and framework types of the bare elements (docs/plan.md D87): what a
 * site's type checker needs to accept `<paidia-playground language="x">` in React,
 * Preact, Solid, Vue templates and Svelte. Printed from the elements' API;
 * the files import the generated interfaces from `@paidia/core/element` (D148).
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements } from "./model.ts";

interface Wanted {
  element?: boolean;
  attributes?: boolean;
  properties?: boolean;
  /** The types of the events' details. */
  details?: boolean;
}

/** `import type { … } from "<path>"` of the generated interfaces a file uses. */
function importFrom(all: ElementModel[], path: string, wanted: Wanted): string {
  const list = [
    ...all.flatMap((e) => [
      ...(wanted.element ? [e.element] : []),
      ...(wanted.attributes ? [`${e.className}Attributes`] : []),
      ...(wanted.properties ? [`${e.className}Properties`] : []),
    ]),
    ...(wanted.details ? allImports(all).names : []),
  ];
  return `import type { ${list.join(", ")} } from "${path}";`;
}

const tags = (all: ElementModel[], line: (e: ElementModel) => string, indent: string) =>
  all.map((e) => `${indent}"${e.tag}": ${line(e)};`).join("\n");

/** `packages/adapters/react/generated/jsx.ts` */
export function reactJsx(): string {
  const all = elements();
  return `${HEADER("React's JSX types of the bare elements")}
import type { DetailedHTMLProps, HTMLAttributes } from "react";
${importFrom(all, "@paidia/core/element", { element: true, attributes: true })}

type Tag<E extends HTMLElement, A> = DetailedHTMLProps<HTMLAttributes<E>, E> & A;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
${tags(all, (e) => `Tag<${e.element}, ${e.className}Attributes>`, "      ")}
    }
  }
}
`;
}

/** `packages/adapters/preact/generated/jsx.ts` */
export function preactJsx(): string {
  const all = elements();
  return `${HEADER("Preact's JSX types of the bare elements")}
import type { HTMLAttributes } from "preact";
${importFrom(all, "@paidia/core/element", { element: true, attributes: true })}

declare module "preact" {
  namespace JSX {
    interface IntrinsicElements {
${tags(all, (e) => `HTMLAttributes<${e.element}> & ${e.className}Attributes`, "      ")}
    }
  }
}
`;
}

/** `packages/adapters/solid/generated/elements.d.ts`, exported as `@paidia/solid/types`. */
export function solidJsx(): string {
  const all = elements();
  return `${HEADER("Solid's JSX types of the bare elements")}
import type { JSX } from "@solidjs/web";
${importFrom(all, "@paidia/core/element", { element: true, attributes: true })}

declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
${tags(all, (e) => `JSX.HTMLAttributes<${e.element}> & ${e.className}Attributes`, "      ")}
    }
  }
}
`;
}

const pascalEvent = (event: string) =>
  event
    .split("-")
    .map((p) => (p[0] ?? "").toUpperCase() + p.slice(1))
    .join("");

/** `packages/adapters/vue/generated/elements.d.ts`, exported as `@paidia/vue/types`. */
export function vueTypes(): string {
  const all = elements();
  const events = (e: ElementModel) =>
    e.events
      .map((v) => ` & { on${pascalEvent(v.event)}?: (event: CustomEvent<${v.detail}>) => void }`)
      .join("");
  return `${HEADER("Vue's global components for the bare elements")}
import type { DefineComponent } from "vue";
${importFrom(all, "@paidia/core/element", { attributes: true, properties: true, details: true })}

declare module "vue" {
  interface GlobalComponents {
${tags(all, (e) => `DefineComponent<${e.className}Attributes & ${e.className}Properties${events(e)}>`, "    ")}
  }
}
`;
}

/** `packages/adapters/svelte/generated/elements.d.ts`, exported as `@paidia/svelte/types`. */
export function svelteTypes(): string {
  const all = elements();
  const events = (e: ElementModel) =>
    e.events
      .map((v) => ` & { "on${v.event}"?: (event: CustomEvent<${v.detail}>) => void }`)
      .join("");
  return `${HEADER("Svelte's element types of the bare elements")}
import type { HTMLAttributes } from "svelte/elements";
${importFrom(all, "@paidia/core/element", { element: true, attributes: true, details: true })}

declare module "svelte/elements" {
  interface SvelteHTMLElements {
${tags(all, (e) => `HTMLAttributes<${e.element}> & ${e.className}Attributes${events(e)}`, "    ")}
  }
}
`;
}
