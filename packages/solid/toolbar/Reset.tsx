/** The Reset button (docs/plan.md D81, D106, D116): the original code comes back. */
import { BoundControl } from "./Control.tsx";
import type { ToolbarItemProps } from "./context.ts";

export function Reset(props: ToolbarItemProps) {
  return <BoundControl class="pg-reset" part="reset" name="reset" pg={props.ctx.pg} />;
}
