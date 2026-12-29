/** The items of what a control's name stands for (docs/plan.md D174), for Copy and Download. */
import type { Item } from "../../protocol/outputs.ts";
import type { Shown } from "../../protocol/parts.ts";
import type { ControlSnapshot } from "./control.ts";

/** A list for each output; none for a control that stands for the playground. A part with a view adds nothing to its output. */
export function itemsNamed(s: ControlSnapshot): (readonly Item[])[] {
  const { output: name } = s;
  if (name === undefined) return [];
  const itemsIn = (output: string) => s.outputs[output]?.items ?? [];
  if (!s.shown) return [itemsIn(name)];
  const twice = (one: Shown) =>
    one.view && s.shown?.some((o) => !o.view && o.output === one.output);
  return s.shown.filter((one) => !twice(one)).map((one) => one.items(itemsIn(one.output)));
}

/** Whether what one of those outputs holds may be a stranger's program's (D115). */
export const foreignNamed = (s: ControlSnapshot): boolean =>
  (s.shown?.map((one) => one.output) ?? [s.output ?? ""]).some((id) => s.outputs[id]?.foreign);
