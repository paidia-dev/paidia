/**
 * The Solid wrapper (docs/plan.md D127, D219), printed from the elements' API:
 * `packages/adapters/solid/generated/components.ts`. Solid 2. A component per element: the type of
 * its props with their texts, the table of its wiring, and the call that renders it, without JSX, so
 * a site needs no Solid compiler plugin for the package (its own JSX still does). What runs is in
 * `solid/host.ts`; the other hand-written parts are the two primitives over the model (`state.ts`)
 * and the views (`views.ts`).
 *
 * Solid 2's JSX spells an attribute as it is (`readonly`, `for`, `class`), not as the DOM property
 * that React's does (`readOnly`, `htmlFor`): each prop is its attribute's name in camel case (D127).
 */
import { HEADER } from "./element-types.ts";
import { type ElementModel, elements, hasCode, importNames, literal, oneLine } from "./model.ts";
import { propLines, type Spelling, slotProps, specName, wiring } from "./props.ts";
import { handler } from "./wrapper.ts";

const SPELLING: Spelling = {
  attribute: "camel",
  slot: "JSX.Element",
  event: handler,
  input: "onInput",
  change: "onChange",
  value: "value",
};

function component(e: ElementModel): string {
  const own = ["style", "children", "ref", "innerHTML", "textContent", "onInput", "onChange"];
  return `/** The props of \`${e.component}\`: HTML's own go to the element too, but \`style\`, which the page's policy refuses. */
export interface ${e.component}Props extends Omit<JSX.HTMLAttributes<${e.element}>, ${own.map((name) => JSON.stringify(name)).join(" | ")}> {
${propLines(e, SPELLING)}
  /** The element, once rendered. */
  ref?: JSX.Ref<${e.element}>;
  /** ${hasCode(e) ? "The static view: a `<pre><code>`. Replaces the one `value` renders." : "The element's content."} */
  children?: JSX.Element;
}

const ${specName(e)} = ${literal({ ...wiring(e, SPELLING), slots: slotProps(e) })} satisfies Spec<${e.component}Props>;

/** <${e.tag}>. ${oneLine(e.summary)} */
export function ${e.component}(props: ${e.component}Props): JSX.Element {
  return renderHost(${specName(e)}, props);
}
`;
}

export function solidComponents(): string {
  const all = elements();
  return `${HEADER("the Solid wrapper of each element")}
import type { JSX } from "@solidjs/web";
import type { ${importNames(all)} } from "@paidia/core/element";
import { renderHost, type Spec } from "../host.ts";

${all.map(component).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
