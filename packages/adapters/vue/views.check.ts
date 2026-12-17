// SPDX-License-Identifier: MIT OR Apache-2.0
// Type check only (`tsc`, in `lint`): Vue's view helpers infer their types from the component, as
// the other frameworks' do (docs/plan.md D124, D127).
import { defineComponent, type PropType } from "vue";
import type { BoundControl, SiteItem, SiteItemCtx, SiteItemViewHandle } from "@paidia/core/element";
import { controlView, itemView } from "./views.ts";

const Chart = defineComponent({
  props: {
    item: { type: Object as PropType<SiteItem<{ points: number[] }>>, required: true },
    ctx: { type: Object as PropType<SiteItemCtx>, required: true },
  },
  setup: () => () => null,
});

/** The data type is the component's: a handler of another data type is refused. */
export const viewed: (
  host: HTMLElement,
  item: SiteItem<{ points: number[] }>,
  ctx: SiteItemCtx,
) => SiteItemViewHandle<{ points: number[] }> = itemView(Chart);

// @ts-expect-error: the component's `item` has `points`, not `other`
export const refused: (
  host: HTMLElement,
  item: SiteItem<{ other: string }>,
  ctx: SiteItemCtx,
) => unknown = itemView(Chart);

const Button = defineComponent({
  props: {
    control: { type: Object as PropType<BoundControl>, required: true },
    context: { type: Object, required: true },
    version: { type: Number, required: true },
  },
  setup: () => () => null,
});
export const controlled = controlView(Button);

/** A component may ask for less of the item than the view is given. */
const Narrow = defineComponent({
  props: { item: { type: Object as PropType<{ data: { points: number[] } }>, required: true } },
  setup: () => () => null,
});
export const narrow: (
  host: HTMLElement,
  item: SiteItem<{ points: number[] }>,
  ctx: SiteItemCtx,
) => unknown = itemView(Narrow);
