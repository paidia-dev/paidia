/** The Reset button (docs/plan.md D81, D106): the original code comes back. */
import { useMessages } from "../messages.ts";
import { Control } from "./Control.tsx";
import type { ToolbarItemProps } from "./context.ts";

export function Reset(props: ToolbarItemProps) {
  const t = useMessages();
  return (
    <Control
      class="pg-reset"
      part="reset"
      label={t("reset")}
      onClick={() => void props.ctx.pg.reset().catch(() => {})}
    />
  );
}
