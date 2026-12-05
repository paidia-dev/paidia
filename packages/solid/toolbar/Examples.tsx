/**
 * The examples menu (docs/plan.md D81, D116): the page's own examples, else the
 * package's. Choosing one replaces the code, or goes to `onExample`.
 */
import { createMemo, For, Show } from "solid-js";
import { control } from "../../core/controls/index.ts";
import { useMessages } from "../messages.ts";
import type { ToolbarItemProps } from "./context.ts";

export function Examples(props: ToolbarItemProps) {
  const t = useMessages();
  const ctx = () => props.ctx;
  // Whether the menu shows and its name are the `examples` control's (D116).
  const state = createMemo(() =>
    control(ctx().pg, "examples", () => ({ examples: ctx().examples().length })).state(t),
  );
  return (
    <Show when={!state().hidden}>
      <select
        class="pg-examples"
        part="examples"
        aria-label={state().label}
        onChange={(event) => {
          const chosen = ctx()
            .examples()
            .find((e) => e.id === event.currentTarget.value);
          const { pg } = ctx();
          const onExample = ctx().onExample();
          if (chosen && onExample) onExample(chosen);
          else if (chosen)
            pg.applyChanges([{ from: 0, to: pg.code.length, insert: chosen.code }], {
              as: "reader",
            });
          event.currentTarget.value = "";
        }}
      >
        <option value="">{state().label}</option>
        <For each={ctx().examples()}>{(e) => <option value={e.id}>{e.label}</option>}</For>
      </select>
    </Show>
  );
}
