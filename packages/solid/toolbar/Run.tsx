/**
 * The Run button (docs/plan.md D12, D81, D106): its label says Run and stays
 * Run while the language loads and while it runs (the button is disabled and
 * `aria-busy`; the indicator carries the words). The download's size follows
 * in a part of its own (`run-size`) until the engine has loaded, so the button
 * keeps its width through the press. A check-only package has "Activate" until
 * its server runs.
 */
import { Show } from "solid-js";
import { useMessages } from "../messages.ts";
import { Control } from "./Control.tsx";
import type { ToolbarItemProps } from "./context.ts";

export function Run(props: ToolbarItemProps) {
  const t = useMessages();
  const ctx = () => props.ctx;
  /** A check-only package's button goes once its server runs. */
  const shown = () => ctx().runs() || ctx().pg.state.server !== "ready";
  const name = () => ctx().pg.language?.name ?? ctx().language() ?? "";
  const label = () => t(ctx().runs() ? "run" : "activate");
  const size = () => {
    const { pg } = ctx();
    return ["idle", "loading", "starting"].includes(pg.state.engine) && pg.language
      ? t("downloadSize", { size: t.bytes(pg.language.download) })
      : undefined;
  };
  /** The full words: the language is named here, not in the visible size. */
  const words = () => {
    const { pg } = ctx();
    return size() && pg.language
      ? t("downloadWords", { action: label(), name: name(), size: t.bytes(pg.language.download) })
      : undefined;
  };
  return (
    <Show when={shown()}>
      <Control
        class="pg-run"
        part="run"
        label={label()}
        size={size()}
        words={words()}
        disabled={ctx().running() || ctx().loading()}
        busy={ctx().running() || ctx().loading()}
        act={ctx().runs() ? "run" : "activate"}
        onClick={(event) => {
          // A press kept on the island (see Playground) is this one.
          ctx().host().closest("astro-island")?.removeAttribute("data-pg-pressed");
          ctx().showRunTab();
          // The event is the reader's action (D115); a check-only package's button activates.
          const { pg } = ctx();
          void (ctx().runs() ? pg.run(undefined, { by: event }) : pg.activate({ by: event })).catch(
            () => {},
          );
        }}
      />
    </Show>
  );
}
