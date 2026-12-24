// SPDX-License-Identifier: MIT OR Apache-2.0
// Type check only (`tsc`, in `lint`): what each wrapper's props take (docs/plan.md D219). A word of
// a fixed set is checked, a list and data are taken, HTML's own names pass and `style` does not.
import type { ProgramStorage } from "../../core/storage.ts";
import type { PaidiaControlAttributes, PaidiaPlaygroundElement } from "../../element/index.ts";
import type { Playground as AngularPlayground, PlaygroundControl } from "../angular/index.ts";
import type {
  PlaygroundControlProps as PreactControl,
  PlaygroundProps as PreactProps,
} from "../preact/index.ts";
import type {
  PlaygroundControlProps as ReactControl,
  PlaygroundProps as ReactProps,
} from "../react/index.ts";
import type {
  PlaygroundControlProps as SolidControl,
  PlaygroundProps as SolidProps,
} from "../solid/index.ts";
import type {
  PlaygroundControlProps as SvelteControl,
  PlaygroundProps as SvelteProps,
} from "../svelte/generated/props.ts";
import type {
  Playground as VuePlayground,
  PlaygroundControl as VuePlaygroundControl,
} from "../vue/index.ts";

type VueProps = InstanceType<typeof VuePlayground>["$props"];
type VueControl = InstanceType<typeof VuePlaygroundControl>["$props"];
/** What an Angular input holds: its lists, which it holds as text, are in the consumer page's template. */
type AngularProps = { [K in "editor" | "storage"]: ReturnType<AngularPlayground[K]> };

declare const store: ProgramStorage;

/** Words, lists of words and data, as every wrapper takes them. */
const given = {
  editor: "plain",
  load: "click",
  toolbar: ["run", "acme.submit"],
  disable: ["rename"],
  variant: [0, 2],
  live: ["run"],
  markers: [{ lines: [1, 2] as [number, number] }],
  storage: store,
} as const;
export const taken: [ReactProps, PreactProps, VueProps, SvelteProps, SolidProps] = [
  { ...given, className: "wide", role: "group", tabIndex: 0, onClick: () => {} },
  { ...given, class: "wide", role: "group", tabIndex: 0, onClick: () => {} },
  { ...given, class: "wide" },
  { ...given, class: "wide", role: "group", tabindex: 0, onclick: () => {} },
  { ...given, class: "wide", role: "group", tabindex: 0, onClick: () => {} },
];
export const angular: AngularProps = {
  editor: given.editor,
  storage: given.storage,
};
export const controls: [ReactControl, PreactControl, VueControl, SvelteControl, SolidControl] = [
  { name: "run" },
  { name: "acme.submit" },
  { name: "run" },
  { name: "run" },
  { name: "run" },
];

// @ts-expect-error: a misspelt word
export const react: ReactProps = { editor: "plian" };
// @ts-expect-error: a misspelt word
export const preact: PreactProps = { load: "egaer" };
// @ts-expect-error: a misspelt word
export const vue: VueProps = { editor: "plian" };
// @ts-expect-error: a misspelt word
export const svelte: SvelteProps = { editor: "plian" };
// @ts-expect-error: a misspelt word
export const solid: SolidProps = { editor: "plian" };
// @ts-expect-error: a misspelt word
export const angularWord: AngularProps["editor"] = "plian";
// @ts-expect-error: no control has this name, and a site's own has a dot
export const reactControl: ReactControl = { name: "runn" };
// @ts-expect-error: no control has this name, and a site's own has a dot
export const angularControl: ReturnType<PlaygroundControl["name"]> = "runn";
// @ts-expect-error: nor has one for the bare element in a template
export const bareControl: PaidiaControlAttributes = { name: "runn" };
// @ts-expect-error: the page's policy refuses a `style` attribute
export const reactStyle: ReactProps = { style: {} };
// @ts-expect-error: the page's policy refuses a `style` attribute
export const solidStyle: SolidProps = { style: "color: red" };

/** The bare element's properties take the same lists, and `null` unsets one. */
export function properties(el: PaidiaPlaygroundElement): void {
  el.toolbar = ["run", "acme.submit"];
  el.disable = ["rename"];
  el.markers = [{ lines: [1, 2] }];
  el.editor = null;
  // @ts-expect-error: a misspelt word
  el.editor = "plian";
}
