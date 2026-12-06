/**
 * The Svelte wrapper (docs/plan.md D89), printed from the elements' API:
 * `packages/adapters/svelte/generated/`: for each element a `<Name>.svelte`
 * (shipped as source, as Svelte libraries are: the site's build compiles it),
 * its `<Name>.svelte.d.ts`, and `props.ts`, the props' types. A component
 *
 * - renders the element with its attributes (so the server's HTML has them), the
 *   code as a `<pre><code>` child (the static view, D80) and the setup, prelude,
 *   tests and examples as `<template>` children;
 * - sets the properties that are not text, and listens to the events, in an
 *   effect, which runs on the client only (after hydration);
 * - keeps `code` bindable: `bind:code`, or `code` with `oncodechange`;
 * - loads the elements' definition in the browser only.
 *
 * Props keep the attributes' names, camelCased (`readonly`, `storageKey`,
 * `for`), as Svelte's own elements do; an event `playground-x` is the prop `onx`
 * and `playground-change` is `oncodechange(code, detail)`. The default snippet
 * (`children`) is the static view. `bind:element` is the custom element.
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

const lit = (value: string) => JSON.stringify(value);
const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The callback prop of an event: `playground-state` is `onstate`, `playground-change` is `oncodechange`. */
export const svelteHandler = (event: string): string =>
  event === "playground-change" ? "oncodechange" : `on${event.replace(/^playground-/, "")}`;

const typeName = (e: ElementModel) => `${e.component}Props`;

function propsInterface(e: ElementModel): string {
  const lines: string[] = [];
  const doc = (text: string) => `  /** ${oneLine(text)} */`;
  for (const a of e.attributes)
    lines.push(doc(a.description), `  ${camel(a.attribute)}?: ${a.type};`);
  if (hasCode(e))
    lines.push(
      doc(
        "The program, bindable: the element shows it, and `bind:code` or `oncodechange` hears the reader's edits. The server's HTML has it as the static view.",
      ),
      "  code?: string;",
      doc("The program the editor starts with, not bound."),
      "  defaultCode?: string;",
    );
  for (const t of e.templates)
    lines.push(
      doc(t.description),
      `  ${t.prop}?: ${t.kind === "examples" ? "readonly ExampleItem[]" : "string"};`,
    );
  for (const p of e.properties) lines.push(doc(p.description), `  ${p.prop}?: ${p.type};`);
  for (const v of e.events)
    if (v.event === "playground-change")
      lines.push(
        doc(
          "The reader changed the code: the new code, then the event's detail. A write by the page (`code`) does not call it.",
        ),
        `  oncodechange?: (code: string, detail: ${v.detail}) => void;`,
      );
    else
      lines.push(
        doc(v.description),
        `  ${svelteHandler(v.event)}?: (detail: ${v.detail}, event: CustomEvent<${v.detail}>) => void;`,
      );
  lines.push(
    doc("The custom element, once rendered: `bind:element`."),
    `  element?: ${e.element} | null;`,
    doc(
      hasCode(e)
        ? "The static view: a snippet that renders a `<pre><code>`. Replaces the one `code` renders."
        : "Content of the element.",
    ),
    "  children?: Snippet;",
  );
  return `/** Props of \`<${e.component}>\`. \`class\`, \`id\`, \`hidden\`, \`title\`, \`lang\`, \`dir\`, \`slot\`, \`data-*\` and \`aria-*\` pass to the element; \`style\` is left out: the page's policy refuses a \`style\` attribute. */
export interface ${typeName(e)} extends Omit<HTMLAttributes<${e.element}>, "style" | "children"> {
${lines.join("\n")}
  [data: \`data-\${string}\`]: unknown;
}
`;
}

export function svelteProps(): string {
  const all = elements();
  const { names } = allImports(all);
  return `${HEADER("the Svelte components' props")}
import type { Snippet } from "svelte";
import type { HTMLAttributes } from "svelte/elements";
import type { ${[...all.map((e) => e.element), ...names].join(", ")} } from "../../../element/generated/elements.ts";

${all.map(propsInterface).join("\n")}`;
}

/** \`Name.svelte.d.ts\`: the component's type. */
export function svelteDeclaration(e: ElementModel): string {
  return `${HEADER(`the type of <${e.component}>`)}
import type { Component } from "svelte";
import type { ${typeName(e)} } from "./props.js";

export type { ${typeName(e)} };

declare const ${e.component}: Component<${typeName(e)}, {}, ${hasCode(e) ? '"code" | "element"' : '"element"'}>;
export default ${e.component};
`;
}

/** \`Name.svelte\` */
export function svelteComponent(e: ElementModel): string {
  const withCode = hasCode(e);
  const attributes = e.attributes.map((a) =>
    a.attribute === "for" ? "for: htmlFor" : camel(a.attribute),
  );
  const bound = [...attributes];
  const markup: string[] = [];
  for (const a of e.attributes) {
    const prop = a.attribute === "for" ? "htmlFor" : camel(a.attribute);
    // A boolean is `true` or absent: an empty string would switch a property off.
    markup.push(
      a.type === "boolean"
        ? `${lit(a.attribute).slice(1, -1)}={${prop} ? true : undefined}`
        : `${lit(a.attribute).slice(1, -1)}={${prop}}`,
    );
  }
  const spec = {
    tag: e.tag,
    properties: e.properties.map((p) => p.prop),
    events: Object.fromEntries(e.events.map((v) => [svelteHandler(v.event), v.event] as const)),
  };
  const handlers = e.events.map((v) => svelteHandler(v.event));
  const templates = e.templates
    .map((t) =>
      t.kind === "examples"
        ? `  {#each examples ?? [] as example}{@html examplePart(example)}{/each}`
        : `  {#if ${t.prop} !== undefined}{@html templatePart(${lit(t.role)}, ${t.prop})}{/if}`,
    )
    .join("\n");
  const props = [
    ...bound,
    ...(withCode ? ["code = $bindable()", "defaultCode"] : []),
    ...e.templates.map((t) => t.prop),
    ...e.properties.map((p) => p.prop),
    ...handlers,
    "element = $bindable(null)",
    "children",
    "...rest",
  ];
  const view = withCode
    ? `  {#if children}{@render children()}{:else if shown !== undefined}<pre><code class={language ? \`language-\${language}\` : undefined}>{shown}</code></pre>{/if}`
    : "  {@render children?.()}";
  const replayable = e.events.filter(
    (v) => v.event === "playground-state" || v.event === "playground-diagnostics",
  );
  const replay = replayable
    .map((v) =>
      v.event === "playground-state"
        ? `      onstate?.(element.state, new CustomEvent("playground-state", { detail: element.state }));`
        : `      ondiagnostics?.({ diagnostics: element.diagnostics }, new CustomEvent("playground-diagnostics", { detail: { diagnostics: element.diagnostics } }));`,
    )
    .join("\n");
  const replayBlock = replay
    ? `    // A model that made its state before the listeners were there: say it once.
    untrack(() => {
      if (element?.playground === undefined) return;
${replay}
    });
`
    : "";
  const listeners = e.events
    .map((v) => {
      const handler = svelteHandler(v.event);
      return v.event === "playground-change"
        ? `    on(${lit(v.event)}, (event) => {
      const detail = event.detail;
      // The page's own write is not an edit to report.
      if (detail?.by === "host") return;
      code = detail.value;
      ${handler}?.(detail.value, detail);
    });`
        : `    on(${lit(v.event)}, (event) => ${handler}?.(event.detail, event));`;
    })
    .join("\n");
  const effectProps = e.properties.length
    ? `  // Properties that are not text, written only when they differ.
  const applied: Record<string, unknown> = {};
  $effect(() => {
    if (!element) return;
    const values = { ${spec.properties.map((p) => p).join(", ")} };
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined || same(applied[name], value)) continue;
      applied[name] = value;
      (element as any)[name] = value;
    }
  });
`
    : "";
  const effectCode = withCode
    ? `  // The controlled code: written only when it differs.
  $effect(() => {
    if (element && code !== undefined && element.value !== code) element.value = code;
  });
`
    : "";
  const first = withCode
    ? "  const first = untrack(() => defaultCode);\n  const shown = $derived(code ?? first);\n"
    : "";
  const helpers = [
    `  const same = ${SAME};`,
    ...(e.templates.length ? [`  const escapeText = ${ESCAPE};`] : []),
  ];
  const templateFns = e.templates.length
    ? `  const templatePart = (role: string, text: string) =>
    \`<template data-\${role}>\${escapeText(text)}</template>\`;
  const examplePart = (x: { id: string; label: string; code: string }) =>
    \`<template data-example data-id="\${escapeText(x.id).replaceAll('"', "&quot;")}" data-label="\${escapeText(x.label).replaceAll('"', "&quot;")}">\${escapeText(x.code)}</template>\`;
`
    : "";
  const imports = `  import { onMount${withCode || replay ? ", untrack" : ""} } from "svelte";
  import type { ${typeName(e)} } from "./props.js";`;
  return `<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<!-- Generated by packages/adapters/gen (docs/plan.md D89): the Svelte component of <${e.tag}>. -->
<!-- Do not edit: \`node packages/adapters/gen/write.ts --write\`. -->
<script lang="ts">
${imports}

  let {
    ${props.join(",\n    ")}
  }: ${typeName(e)} = $props();

${helpers.join("\n")}
${templateFns}${first}
  onMount(() => {
    // The elements' definition, in the browser only.
    void import("paidia/element/define");
  });

  // Listeners: once per element. Each calls the handler of the latest render.
  $effect(() => {
    if (!element) return;
    const el = element;
    const offs: (() => void)[] = [];
    const on = (type: string, listener: (event: CustomEvent) => void) => {
      el.addEventListener(type, listener as EventListener);
      offs.push(() => el.removeEventListener(type, listener as EventListener));
    };
${listeners}
${replayBlock}    return () => {
      for (const off of offs) off();
    };
  });
${effectProps}${effectCode}</script>

${e.attributes.some((a) => a.attribute === "scope") ? "<!-- svelte-ignore a11y_misplaced_scope: `scope` is the playground's, not a table cell's -->\n" : ""}<${e.tag}
  bind:this={element}
  ${markup.join("\n  ")}
  {...rest}
>
${view}${templates ? `\n${templates}` : ""}
</${e.tag}>
`;
}

const SAME = `(a: unknown, b: unknown): boolean => {
    if (Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    const plain = (v: object) => [Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(v));
    if (!plain(a) || !plain(b)) return false;
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }`;

const ESCAPE = `(text: string) =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\\u00a0", "&nbsp;")`;

/** Every file of the Svelte wrapper: path under `packages/adapters/svelte/generated/` and text. */
export function svelteFiles(): [string, string][] {
  const all = elements();
  return [
    ["props.ts", svelteProps()],
    ...all.flatMap((e): [string, string][] => [
      [`${e.component}.svelte`, svelteComponent(e)],
      [`${e.component}.svelte.d.ts`, svelteDeclaration(e)],
    ]),
  ];
}
