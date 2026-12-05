/** The Stop button (docs/plan.md D81, D106, D116): there while a run is in progress. */
import { BoundControl } from "./Control.tsx";
import type { ToolbarItemProps } from "./context.ts";

export function Stop(props: ToolbarItemProps) {
  return <BoundControl class="pg-stop" part="stop" name="stop" pg={props.ctx.pg} />;
}
