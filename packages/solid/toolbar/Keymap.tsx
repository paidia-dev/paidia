/** The Vim keys checkbox (docs/plan.md D33, D81, D116): the `keymap` control's label and state. */
import { createMemo } from "solid-js";
import { control } from "../../core/controls/index.ts";
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Keymap(props: ToolbarItemProps) {
  const t = useMessages();
  const state = createMemo(() =>
    control(props.ctx.pg, "keymap", () => ({ keymap: props.ctx.keymap() })).state(t),
  );
  return (
    <label class="pg-keymap" part="keymap">
      <input
        type="checkbox"
        checked={state().pressed ?? false}
        onChange={(event) =>
          props.ctx.model.setKeymap(event.currentTarget.checked ? "vim" : "default")
        }
      />{" "}
      {state().label}
    </label>
  );
}
