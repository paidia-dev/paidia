/**
 * The Svelte wrapper (docs/plan.md D89, D127), printed from the elements' API:
 * `packages/adapters/svelte/generated/`: for each element a `<Name>.svelte`
 * (shipped as source, as Svelte libraries are: the site's build compiles it),
 * its `<Name>.svelte.d.ts`, and `props.ts`, the props' types. A component
 *
 * - renders the element with its attributes (so the server's HTML has them) and the
 *   code as a `<pre><code>` child (the static view, D80), made once from the first value: the
 *   element reads a later change of its children as the site's new text;
 * - sets the properties that are not text (also `setup`, `prelude`, `tests`, `stdin`,
 *   `solution`, `afterCode` and `examples`: no markup of the wrapper's own), and listens to the events, in an
 *   effect, which runs on the client only (after hydration);
 * - binds the code both ways, `bind:value` (`$bindable`), or `value` with `onchange`; it is
 *   written to the element when it changes, never over the reader's edits (the element
 *   ignores an echo of a text it reported);
 * - renders each named slot as a snippet prop (`runIcon`) in a `<span slot>`;
 * - loads the elements' definition in the browser only.
 *
 * Props keep the attributes' names, camelCased (`readonly`, `storageKey`,
 * `for`), as Svelte's own elements do; an event `playground-x` is the prop `onx`
 * and `playground-change` is `onchange(value, detail)`. The default snippet
 * (`children`) is the static view. `bind:element` is the custom element.
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

const lit = (value: string) => JSON.stringify(value);

/** The callback prop of an event: `playground-state` is `onstate`, `playground-change` is `onchange`. */
export const svelteHandler = (event: string): string => `on${event.replace(/^playground-/, "")}`;

const typeName = (e: ElementModel) => `${e.component}Props`;

function propsInterface(e: ElementModel): string {
  const lines: string[] = [];
  const doc = (text: string) => `  /** ${oneLine(text)} */`;
  for (const a of e.attributes) lines.push(doc(a.description), `  ${a.camel}?: ${a.type};`);
  if (hasCode(e))
    lines.push(
      doc(
        "The program, bindable: the element shows it, and `bind:value` or `onchange` hears the reader's edits; the reader's text stays (the element ignores a text it reported). The server's HTML has it as the static view.",
      ),
      "  value?: string;",
      doc("The program the editor starts with, not bound."),
      "  defaultValue?: string;",
    );
  for (const p of e.properties) lines.push(doc(p.description), `  ${p.prop}?: ${p.type};`);
  for (const s of e.slots)
    lines.push(doc(`Slot \`${s.name}\`. ${s.description}`), `  ${s.prop}?: Snippet;`);
  for (const v of e.events)
    if (v.event === "playground-change")
      lines.push(
        doc(
          "The code changed: the new text, then the event's detail. Called for every change but the wrapper's own writes (`value`).",
        ),
        `  onchange?: (value: string, detail: ${v.detail}) => void;`,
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
        ? "The static view: a snippet that renders a `<pre><code>`. Replaces the one `value` renders."
        : "Content of the element.",
    ),
    "  children?: Snippet;",
  );
  return `/** Props of \`<${e.component}>\`. \`class\`, \`id\`, \`hidden\`, \`title\`, \`lang\`, \`dir\`, \`slot\`, \`data-*\` and \`aria-*\` pass to the element; \`style\` is left out: the page's policy refuses a \`style\` attribute. */
export interface ${typeName(e)} extends Omit<HTMLAttributes<${e.element}>, "style" | "children" | "onchange"> {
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
import type { ${[...all.flatMap((e) => [e.element, `${e.className}EventMap`]), ...names].join(", ")} } from "@paidia/core/element";

${all.map(propsInterface).join("\n")}
// The elements' interfaces and the maps of their events, as every framework package exports them.
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}

/** \`Name.svelte.d.ts\`: the component's type. */
export function svelteDeclaration(e: ElementModel): string {
  return `${HEADER(`the type of <${e.component}>`)}
import type { Component } from "svelte";
import type { ${typeName(e)} } from "./props.js";

export type { ${typeName(e)} };

declare const ${e.component}: Component<${typeName(e)}, {}, ${hasCode(e) ? '"value" | "element"' : '"element"'}>;
export default ${e.component};
`;
}

/** \`Name.svelte\` */
export function svelteComponent(e: ElementModel): string {
  const withCode = hasCode(e);
  const attributes = e.attributes.map((a) => (a.attribute === "for" ? "for: htmlFor" : a.camel));
  const bound = [...attributes];
  const markup: string[] = [];
  for (const a of e.attributes) {
    const prop = a.attribute === "for" ? "htmlFor" : a.camel;
    // A boolean is \`true\` or absent: an empty string would switch a property off.
    const key = /^[a-z]+$/.test(a.attribute) ? a.attribute : lit(a.attribute);
    markup.push(
      a.type === "boolean"
        ? `${key}: ${prop} ? true : undefined`
        : a.alone !== undefined
          ? // A flag with words: `true`, and `""` as the attribute alone has it, are its words (`alone`).
            `${key}: ${prop} === true || ${prop} === "" ? ${lit(a.alone)} : ${prop} || undefined`
          : prop === key
            ? prop
            : `${key}: ${prop}`,
    );
  }
  const handlers = e.events.map((v) => svelteHandler(v.event));
  const props = [
    ...bound,
    ...(withCode ? ["value = $bindable()", "defaultValue"] : []),
    ...e.properties.map((p) => p.prop),
    ...e.slots.map((s) => s.prop),
    ...handlers,
    "element = $bindable(null)",
    "children",
    "...rest",
  ];
  // One block for every slot: a snippet, if given, in a span of the slot's name.
  const slots = e.slots.length
    ? "  {#each slotted as [slot, snippet] (slot)}<span {slot}>{@render snippet()}</span>{/each}"
    : "";
  const slotted = e.slots.length
    ? `  const slotted = $derived(
    Object.entries({ ${e.slots.map((s) => `${/^[a-z]+$/.test(s.name) ? s.name : lit(s.name)}: ${s.prop}`).join(", ")} }).filter(
      (entry): entry is [string, Snippet] => entry[1] !== undefined,
    ),
  );
`
    : "";
  const view = withCode
    ? `  {#if children}{@render children()}{:else if first !== undefined}<pre><code class={firstLanguage ? \`language-\${firstLanguage}\` : undefined}>{first + "\\n"}</code></pre>{/if}`
    : "  {@render children?.()}";
  const replayable = e.events.filter(
    (v) => v.event === "playground-state" || v.event === "playground-diagnostics",
  );
  const replay = replayable
    .map((v) =>
      v.event === "playground-state"
        ? `      onstate?.(element.playground.state, new CustomEvent("playground-state", { detail: element.playground.state }));`
        : `      ondiagnostics?.({ diagnostics: element.playground.snapshot.diagnostics }, new CustomEvent("playground-diagnostics", { detail: { diagnostics: element.playground.snapshot.diagnostics } }));`,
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
        ? `      ${lit(v.event)}: (event) => {
        const detail = event.detail;
        // Only the reader's edits: not the site's own writes, nor text from elsewhere (D192).
        if (detail?.by !== "reader") return;
        applied = detail.code;
        value = detail.code;
        ${handler}?.(detail.code, detail);
      },`
        : `      ${lit(v.event)}: (event) => ${handler}?.(event.detail, event),`;
    })
    .join("\n");
  const effectProps = e.properties.length
    ? `  // Properties that are not text, written only when they differ.
  const given: Record<string, unknown> = {};
  $effect(() => {
    if (element) assign(element, given, { ${e.properties.map((p) => p.prop).join(", ")} });
  });
`
    : "";
  const effectCode = withCode
    ? `  // The value: written when it changed, never over what the reader typed.
  $effect(() => {
    if (element && value !== undefined && !Object.is(applied, value)) {
      applied = value;
      element.value = value;
    }
  });
`
    : "";
  const first = withCode
    ? `  // The static view is made once, from the first value: the element reads a later change of it as the site's text.
  const first = untrack(() => value ?? defaultValue);
  const firstLanguage = untrack(() => language);
  // What the element has been given: the first value is already its text.
  let applied: string | undefined = first;
`
    : "";
  const imports = `  import { getAllContexts, onMount${withCode || replay ? ", untrack" : ""}${e.slots.length ? ", type Snippet" : ""} } from "svelte";
  import { ${e.properties.length ? "assign, " : ""}defineElements, listen } from "../host.js";
  import { adopt } from "../portals.js";
  import type { ${typeName(e)} } from "./props.js";`;
  return `<!-- SPDX-License-Identifier: MIT OR Apache-2.0 -->
<!-- Generated by packages/adapters/gen (docs/plan.md D89, D127): the Svelte component of <${e.tag}>. -->
<!-- Do not edit: \`node packages/adapters/gen/write.ts --write\`. -->
<script lang="ts">
${imports}

  let {
    ${props.join(",\n    ")}
  }: ${typeName(e)} = $props();

${first}  const attrs = $derived({ ${markup.join(", ")} });
${slotted}
  onMount(() => {
    // The elements' definition, in the browser only.
    void defineElements();
  });

  // The views a site registered (itemView, controlView) mount with this component's contexts.
  const contexts = getAllContexts();
  $effect(() => {
    if (element) return adopt(element, contexts);
  });

  // Listeners: once per element. Each calls the handler of the latest render.
  $effect(() => {
    if (!element) return;
    const el = element;
    const off = listen(el, {
${listeners}
    });
${replayBlock}    return off;
  });
${effectProps}${effectCode}</script>

${e.attributes.some((a) => a.attribute === "scope") ? "<!-- svelte-ignore a11y_misplaced_scope: `scope` is the playground's, not a table cell's -->\n" : ""}<${e.tag}
  bind:this={element}
  {...attrs}
  {...rest}
>
${view}${slots ? `\n${slots}` : ""}
</${e.tag}>
`;
}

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
