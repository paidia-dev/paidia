/**
 * The Run button (docs/plan.md D12, D81, D106, D116): its label says Run and stays
 * Run while the language loads and while it runs (the button is disabled and
 * `aria-busy`; the indicator carries the words). The download's size follows
 * in a part of its own (`run-size`) until the engine has loaded, so the button
 * keeps its width through the press. A check-only package has "Activate" until
 * its server runs. All of that is the `run` control's (`paidia/controls`); this
 * draws it.
 */
import { BoundControl } from "./Control.tsx";
import type { ToolbarItemProps } from "./context.ts";

export function Run(props: ToolbarItemProps) {
  const ctx = () => props.ctx;
  return (
    <BoundControl
      class="pg-run"
      part="run"
      name="run"
      pg={ctx().pg}
      before={() => {
        // A press kept on the island (see Playground) is this one.
        ctx().host().closest("astro-island")?.removeAttribute("data-pg-pressed");
        ctx().showRunTab();
      }}
    />
  );
}
