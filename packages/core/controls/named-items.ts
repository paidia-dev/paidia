/** The items of what a control's name stands for (docs/plan.md D174), for Copy and Download. */
import type { Item } from "../../protocol/outputs.ts";
import type { ControlSnapshot } from "./control.ts";

/** A list for each output; none for a control that stands for the playground. */
export function itemsNamed(s: ControlSnapshot): (readonly Item[])[] {
  const { output: name } = s;
  if (name === undefined) return [];
  const itemsIn = (output: string) => s.outputs[output]?.items ?? [];
  return s.shown ? s.shown.map((one) => one.items(itemsIn(one.output))) : [itemsIn(name)];
}

/** Whether what one of those outputs holds may be a stranger's program's (D115). */
export const foreignNamed = (s: ControlSnapshot): boolean =>
  (s.shown?.map((one) => one.output) ?? [s.output ?? ""]).some((id) => s.outputs[id]?.foreign);
