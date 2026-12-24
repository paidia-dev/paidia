/**
 * The Vue wrapper (docs/plan.md D89, D127, D219), printed from the elements' API:
 * `packages/adapters/vue/generated/components.ts`. One `defineComponent` per element: its declared
 * props, events and slots with their texts, the table of its wiring, and a `setup` that calls
 * `useHost`, which is what runs (`vue/host.ts`). No template compiler runs in the package, and a site
 * needs no `isCustomElement` setting.
 *
 * Props keep the attributes' names in camel case (`readonly`, `storageKey`, `for`), because that is
 * how a Vue template spells them; an event `playground-x` is `@x`, a change of the code `@input`
 * beside `update:modelValue`, and the reader's committed one `@change`. HTML's own attributes and the
 * page's listeners pass through as attrs.
 */
import { HEADER } from "./element-types.ts";
import { type ElementModel, elements, hasCode, importNames, literal, oneLine } from "./model.ts";
import { type Spelling, specName, tellings, valueProps, wiring } from "./props.ts";

const lit = (value: string) => JSON.stringify(value);

const SPELLING: Spelling = {
  attribute: "camel",
  event: (name) => name,
  input: "input",
  change: "change",
  value: "modelValue",
};

const propsName = (e: ElementModel) =>
  `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Props`;

/**
 * A prop's declaration. Only a Boolean needs a default (without one, Vue turns a missing prop into
 * false); a type of one constructor is that constructor, which keeps the module small.
 */
function declared(type: string): string {
  if (type === "boolean") return "{ type: Boolean, default: undefined }";
  if (type === "number") return "Number";
  if (type === "string") return "String";
  if (/^("[a-z-]+"( \| )?)+$/.test(type)) return `String as PropType<${type}>`;
  if (type.startsWith("boolean | string | readonly "))
    return `{ type: [Boolean, String, Array] as PropType<${type}>, default: undefined }`;
  if (/^string \| readonly [^|]*\[\]$|^string \| readonly \([^)]*\)\[\]$/.test(type))
    return `[String, Array] as PropType<${type}>`;
  return `null as unknown as PropType<${type}>`;
}

function component(e: ElementModel): string {
  const lines = (list: readonly { text: string; line: string }[]) =>
    list.map(({ text, line }) => `    /** ${oneLine(text)} */\n    ${line}`).join("\n");
  const props = valueProps(e, SPELLING).map((p) => ({
    text: p.text,
    line: `${p.name}: ${declared(p.type)},`,
  }));
  const told = tellings(e, SPELLING);
  const emits = told.flatMap((t) => {
    const given = t.given.map(([name, type]) => `_${name}: ${type}`).join(", ");
    const line = `    ${lit(t.name)}: (${given}) => true,`;
    return t.event === "playground-change"
      ? [line, `    ${lit("update:modelValue")}: (_value: string) => true,`]
      : [line];
  });
  const slots = [
    {
      text: hasCode(e)
        ? "The static view, for a server's markup with colours: a `<pre><code>`. Replaces the one `modelValue` renders."
        : "The element's content.",
      line: "default?: () => VNode[];",
    },
    ...e.slots.map((s) => ({ text: s.description, line: `${lit(s.name)}?: () => VNode[];` })),
  ];
  const table = { ...wiring(e, SPELLING), slots: e.slots.map((s) => s.name) };
  return `const ${propsName(e)} = {
${lines(props)}
};

const ${specName(e)} = ${literal(table)} satisfies Spec<typeof ${propsName(e)}>;

/** <${e.tag}>. ${oneLine(e.summary)} */
export const ${e.component} = defineComponent({
  name: ${lit(e.component)},
  inheritAttrs: false,
  props: ${propsName(e)},
  emits: {
${emits.join("\n")}
  },
  slots: Object as SlotsType<{
${lines(slots)}
  }>,
  setup: (props, context) => useHost(${specName(e)}, props, context),
});
`;
}

export function vueComponents(): string {
  const all = elements();
  return `${HEADER("the Vue wrapper of each element")}
import { defineComponent } from "vue";
import type { PropType, SlotsType, VNode } from "vue";
import type { ${importNames(all)} } from "@paidia/core/element";
import { type Spec, useHost } from "../host.ts";

${all.map(component).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
