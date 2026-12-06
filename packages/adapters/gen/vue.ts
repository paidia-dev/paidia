/**
 * The Vue wrapper (docs/plan.md D89), printed from the elements' API:
 * `packages/adapters/vue/generated/components.ts`. One `defineComponent` per
 * element, written with `h()`, so no template compiler runs in the package and
 * a site needs no `isCustomElement` setting. It
 *
 * - renders the element with its attributes (so the server's HTML has them), the
 *   code as a `<pre><code>` child (the static view, D80) and the setup, prelude,
 *   tests and examples as `<template>` children;
 * - sets the properties that are not text, and listens to the events, after
 *   mounting (which is also after hydration);
 * - keeps `code` controlled: `v-model:code`, or `code` with `@code-change`;
 * - loads the elements' definition in the browser only.
 *
 * Differences from the React and Preact wrappers: props keep the attributes'
 * names, camelCased (`readonly`, `storageKey`, `for`), because that is how a Vue
 * template spells them; an event `playground-x` is `@x`, and `playground-change`
 * is `@code-change(code, detail)` and `update:code`.
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

const lit = (value: string) => JSON.stringify(value);

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** The event name a Vue template listens to: `playground-state` is `state`, `playground-change` is `code-change`. */
export const vueEvent = (event: string): string =>
  event === "playground-change" ? "code-change" : event.replace(/^playground-/, "");

const specName = (e: ElementModel) => `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec`;

/** The Vue type of a prop's runtime declaration. */
const runtimeType = (type: string) =>
  type === "boolean" ? "Boolean" : type === "number" ? "Number" : "String";

function propsOf(e: ElementModel): string {
  const lines: string[] = [];
  const add = (name: string, doc: string, declaration: string) =>
    lines.push(`    /** ${oneLine(doc)} */`, `    ${name}: ${declaration},`);
  for (const a of e.attributes)
    add(camel(a.attribute), a.description, `{ type: ${runtimeType(a.type)}, default: undefined }`);
  if (hasCode(e)) {
    add(
      "code",
      "The program, controlled: the element shows it, and `@code-change` or `v-model:code` hears the reader's edits. The server's HTML has it as the static view.",
      "{ type: String, default: undefined }",
    );
    add(
      "defaultCode",
      "The program the editor starts with, not controlled.",
      "{ type: String, default: undefined }",
    );
  }
  for (const t of e.templates)
    add(
      t.prop,
      t.description,
      t.kind === "examples"
        ? "{ type: Array as PropType<readonly ExampleItem[]>, default: undefined }"
        : "{ type: String, default: undefined }",
    );
  for (const p of e.properties)
    add(
      p.prop,
      p.description,
      `{ type: null as unknown as PropType<${p.type}>, default: undefined }`,
    );
  for (const name of ["id", "title", "lang", "dir"])
    add(
      name,
      `The element's \`${name}\`.`,
      name === "dir"
        ? '{ type: String as PropType<"ltr" | "rtl" | "auto">, default: undefined }'
        : "{ type: String, default: undefined }",
    );
  add("hidden", "The element's `hidden`.", "{ type: Boolean, default: undefined }");
  return lines.join("\n");
}

function emitsOf(e: ElementModel): string {
  return e.events
    .map((v) =>
      v.event === "playground-change"
        ? `    ${lit("code-change")}: (_code: string, _detail: ${v.detail}) => true,\n    ${lit("update:code")}: (_code: string) => true,`
        : `    ${lit(vueEvent(v.event))}: (_detail: ${v.detail}, _event: CustomEvent<${v.detail}>) => true,`,
    )
    .join("\n");
}

function spec(e: ElementModel): string {
  const attributes = e.attributes
    .map((a) => `    ${camel(a.attribute)}: ${lit(a.attribute)},`)
    .join("\n");
  const booleans = e.attributes
    .filter((a) => a.type === "boolean")
    .map((a) => lit(camel(a.attribute)))
    .join(", ");
  const properties = e.properties.map((p) => lit(p.prop)).join(", ");
  const events = e.events.map((v) => `    ${lit(vueEvent(v.event))}: ${lit(v.event)},`).join("\n");
  const replay = e.events
    .filter((v) => v.event === "playground-state" || v.event === "playground-diagnostics")
    .map((v) =>
      v.event === "playground-state"
        ? `    ${lit("state")}: (el) => el.state,`
        : `    ${lit("diagnostics")}: (el) => ({ diagnostics: el.diagnostics }),`,
    )
    .join("\n");
  return `const ${specName(e)}: Spec = {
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

function component(e: ElementModel): string {
  const children: string[] = [];
  if (hasCode(e))
    children.push(
      "...(slots.default ? slots.default() : staticView(props.language, props.code ?? first))",
    );
  else children.push("...(slots.default ? slots.default() : [])");
  if (e.templates.length > 0)
    children.push(
      `...templates([${e.templates
        .map((t) =>
          t.kind === "examples"
            ? `...examplePart(props.${t.prop})`
            : `...templatePart(${lit(t.role)}, props.${t.prop})`,
        )
        .join(", ")}])`,
    );
  const head = hasCode(e) ? "    const first = props.defaultCode;\n" : "";
  return `/** <${e.tag}>. ${oneLine(e.summary)} */
export const ${e.component} = defineComponent({
  name: ${lit(e.component)},
  inheritAttrs: false,
  props: {
${propsOf(e)}
  },
  emits: {
${emitsOf(e)}
  },
  slots: Object as SlotsType<{
    /** The static view, for a server's markup with colours: a \`<pre><code>\`. Replaces the one \`code\` renders. */
    default?: () => VNode[];
  }>,
  setup(props, { attrs, emit, expose, slots }) {
${head}    return useHost(${specName(e)}, props, attrs, emit, expose, () => [${children.join(", ")}]);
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
  /** Emitted event to DOM event. */
  events: Readonly<Record<string, string>>;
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

/** Equal by identity, or two plain objects or arrays of equal JSON: an inline \`:messages="{ … }"\` is not a change. */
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

const escapeText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\\u00a0", "&nbsp;");

/** The code as the element's static view: \`<pre><code class="language-x">\`. */
function staticView(language: string | undefined, code: string | undefined): VNode[] {
  if (code === undefined) return [];
  return [h("pre", null, [h("code", language ? { class: \`language-\${language}\` } : null, code)])];
}

const escapeAttribute = (text: string) => escapeText(text).replaceAll('"', "&quot;");

/** A \`<template data-role>\` child that holds text, as markup; the element reads its content. */
function templatePart(role: string, text: string | undefined): string[] {
  if (text === undefined) return [];
  return [\`<template data-\${role}>\${escapeText(text)}</template>\`];
}

function examplePart(list: readonly { id: string; label: string; code: string }[] | undefined): string[] {
  return (list ?? []).map(
    (x) =>
      \`<template data-example data-id="\${escapeAttribute(x.id)}" data-label="\${escapeAttribute(x.label)}">\${escapeText(x.code)}</template>\`,
  );
}

/**
 * The templates as one static node. A \`<template>\` is not made with \`h()\`: Vue reads a
 * template element's content as the children of a conditional while hydrating, which
 * these are not. The markup is the node's key, so a change replaces the node.
 */
function templates(parts: string[]): VNode[] {
  if (parts.length === 0) return [];
  const markup = parts.join("");
  const node = createStaticVNode(markup, parts.length);
  node.key = markup;
  return [node];
}

/**
 * Renders one element and wires it: the attributes as attributes; properties
 * and listeners after mounting (which follows hydration, and is before or after
 * the element is defined: the element takes over a property set on it before
 * that). Returns the render function; \`element\` is exposed.
 */
function useHost(
  spec: Spec,
  props: Record<string, any>,
  attrs: Record<string, unknown>,
  emit: (event: any, ...args: any[]) => void,
  expose: (exposed: Record<string, unknown>) => void,
  children: () => VNode[],
): () => VNode {
  const element = shallowRef<any>(null);
  const applied: Record<string, unknown> = {};
  expose({ element });
  let off: (() => void)[] = [];
  onMounted(() => {
    void defineElements();
    const el = element.value;
    if (!el) return;
    off = Object.entries(spec.events).map(([name, type]) => {
      const listener = (event: Event) => {
        const detail = (event as CustomEvent).detail;
        if (name === "code-change") {
          // The page's own write is not an edit to report.
          if (detail?.by === "host") return;
          emit("code-change", detail.value, detail);
          emit("update:code", detail.value);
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
  });
  // Properties, and the controlled code: written only when they differ.
  watchPostEffect(() => {
    const el = element.value;
    const values = spec.properties.map((name) => props[name]);
    const code = spec.code ? props["code"] : undefined;
    if (!el) return;
    spec.properties.forEach((name, i) => {
      const value = values[i];
      if (value === undefined || same(applied[name], value)) return;
      applied[name] = value;
      el[name] = value;
    });
    if (code !== undefined && el.value !== code) el.value = code;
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
    return h(spec.tag, attributes, children());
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
import { createStaticVNode, defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watchPostEffect } from "vue";
import type { PropType, SlotsType, VNode } from "vue";
${elementImport}
${RUNTIME}
${all.map((e) => `${spec(e)}\n${component(e)}`).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
