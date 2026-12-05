/**
 * The Run button (docs/plan.md D12, D81, D106): its label says Run, and before
 * the first press the download's size follows in a part of its own
 * (`run-size`). A check-only package has "Activate" until its server runs.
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
  const label = () => {
    if (ctx().loading()) return t("loadingLanguage", { name: name() });
    return t(ctx().runs() ? "run" : "activate");
  };
  const size = () => {
    const { pg } = ctx();
    return pg.state.engine === "idle" && pg.language
      ? t("downloadSize", { name: name(), size: t.bytes(pg.language.download) })
      : undefined;
  };
  return (
    <Show when={shown()}>
      <Control
        class="pg-run"
        part="run"
        label={label()}
        size={size()}
        disabled={ctx().running() || ctx().loading()}
        onClick={() => {
          // A press kept on the island (see Playground) is this one.
          ctx().host().closest("astro-island")?.removeAttribute("data-pg-pressed");
          ctx().showRunTab();
          void ctx().pg.run(undefined, { by: "reader" }).catch(() => {});
        }}
      />
    </Show>
  );
}
