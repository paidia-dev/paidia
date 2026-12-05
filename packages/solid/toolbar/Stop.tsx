/** The Stop button (docs/plan.md D81, D106): there while a run is in progress. */
import { Show } from "solid-js";
import { useMessages } from "../messages.ts";
import { Control } from "./Control.tsx";
import type { ToolbarItemProps } from "./context.ts";

export function Stop(props: ToolbarItemProps) {
  const t = useMessages();
  return (
    <Show when={props.ctx.running()}>
      <Control class="pg-stop" part="stop" label={t("stop")} onClick={() => props.ctx.pg.cancel()} />
    </Show>
  );
}
