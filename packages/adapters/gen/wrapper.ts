/**
 * The React and Preact wrappers (docs/plan.md D87, D127, D219), printed from the elements' API:
 * `packages/adapters/<framework>/generated/components.ts`. A component per element: the type of its
 * props with their texts, the table of its wiring, and the call that renders it. What runs is in
 * files of its own: `shared/use-host.ts`, which both packages have, and `<framework>/host.ts`.
 *
 * `ref` is a prop (React 19, Preact) and gives the element. The other hand-written parts are the
 * hooks (`hooks.ts`), the views (`views.ts`) and, for React, the server component `StaticCode`
 * (`server.ts`).
 */
import { HEADER } from "./element-types.ts";
import { type ElementModel, elements, hasCode, importNames, literal, oneLine } from "./model.ts";
import { propLines, type Spelling, slotProps, specName, wiring } from "./props.ts";

export type Framework = "react" | "preact";

const pascal = (name: string) => name.replace(/(?:^|-)([a-z])/g, (_, c: string) => c.toUpperCase());
/** The handler prop of the event `playground-<name>`. */
export const handler = (name: string): string => `on${pascal(name)}`;

/** React calls `onChange` at each edit, as for its own fields; `onInput` is the DOM's there. */
const SPELLING: Record<Framework, Spelling> = {
  react: {
    attribute: "prop",
    slot: "ReactNode",
    event: handler,
    input: "onChange",
    value: "value",
  },
  preact: {
    attribute: "prop",
    slot: "ComponentChildren",
    event: handler,
    input: "onInput",
    change: "onChange",
    value: "value",
  },
};

const VIEW =
  "The static view, for a server component: a `<pre><code>`, `<StaticCode>`. Replaces the one `value` renders.";

function component(e: ElementModel, fw: Framework): string {
  const spelling = SPELLING[fw];
  const own = ["style", "children", "dangerouslySetInnerHTML", spelling.input, spelling.change];
  const omitted = own.filter((name) => name !== undefined).map((name) => JSON.stringify(name));
  return `/** The props of \`${e.component}\`: HTML's own go to the element too, but \`style\`, which the page's policy refuses. */
export interface ${e.component}Props extends Omit<HTMLAttributes<${e.element}>, ${omitted.join(" | ")}> {
${propLines(e, spelling)}
  /** ${hasCode(e) ? VIEW : "The element's content."} */
  children?: ${spelling.slot};
  [data: \`data-\${string}\`]: string | number | boolean | undefined;
}

const ${specName(e)} = ${literal({ ...wiring(e, spelling), slots: slotProps(e) })} satisfies Spec<${e.component}Props>;

/** <${e.tag}>. ${oneLine(e.summary)} */
export function ${e.component}(props: ${e.component}Props & { ref?: Ref<${e.element}> }): ${fw === "react" ? "ReactElement" : "VNode"} {
  return useHost(${specName(e)}, props, props.ref);
}
`;
}

export function wrapperComponents(fw: Framework): string {
  const all = elements();
  const framework =
    fw === "react"
      ? `import type { HTMLAttributes, ReactElement, ReactNode, Ref } from "react";`
      : `import type { ComponentChildren, HTMLAttributes, Ref, VNode } from "preact";`;
  return `${fw === "react" ? '"use client";\n' : ""}${HEADER(`the ${fw === "react" ? "React" : "Preact"} wrapper of each element`)}
${framework}
import type { ${importNames(all)} } from "@paidia/core/element";
import { type Spec, useHost } from "../host.ts";

${all.map((e) => component(e, fw)).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
