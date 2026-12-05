/**
 * The toolbar (docs/plan.md D81): the language's name, the status indicator
 * (D106), the items in the order
 * the page asked for, the `toolbar` slot, and the note that the engine runs
 * as JavaScript. One file per item; a later item is a file and a line here.
 */
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { useMessages } from "../messages.ts";
import type { ToolbarContext, ToolbarItem, ToolbarItemProps } from "./context.ts";
import { Examples } from "./Examples.tsx";
import { Indicator } from "./Indicator.tsx";
import { Keymap } from "./Keymap.tsx";
import { Reset } from "./Reset.tsx";
import { Run } from "./Run.tsx";
import { Stop } from "./Stop.tsx";
import { Uses } from "../Uses.tsx";

export type { ExampleEntry, ToolbarContext, ToolbarItem } from "./context.ts";

/** The item components by name. */
const ITEMS: Record<ToolbarItem, (props: ToolbarItemProps) => JSX.Element> = {
  run: Run,
  stop: Stop,
  reset: Reset,
  examples: Examples,
  keymap: Keymap,
};

export function Toolbar(props: {
  ctx: ToolbarContext;
  items: readonly ToolbarItem[];
  onUse?: ((id: string) => void) | undefined;
}) {
  const t = useMessages();
  const pg = () => props.ctx.pg;
  /** Why the engine runs without its preferred build, if it does. */
  const fallbackText = () => {
    const f = pg().state.variant?.fallback;
    return f?.kind === "missing"
      ? t("missingFeatures", { features: t.list(f.probes) })
      : f?.kind === "refused"
        ? f.error.message
        : undefined;
  };
  return (
    <div class="pg-toolbar" part="toolbar">
      <span class="pg-language" part="language">
        {pg().language?.name ?? props.ctx.language()}
        <Show when={pg().snapshot.uses.length > 0}>
          <Uses uses={pg().snapshot.uses} onUse={props.onUse} />
        </Show>
      </span>
      <Indicator
        activity={props.ctx.activity}
        {...(props.ctx.onIndicator ? { onShown: props.ctx.onIndicator } : {})}
      />
      <For each={props.items}>{(item) => ITEMS[item]?.({ ctx: props.ctx })}</For>
      <slot name="toolbar" />
      <Show when={fallbackText()}>
        <span class="pg-note" part="note" title={fallbackText()}>
          {t("jsFallback")}
        </span>
      </Show>
    </div>
  );
}
