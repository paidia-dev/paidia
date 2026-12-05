/**
 * One output of a playground, on its own (docs/plan.md D40, D69): its status
 * and items, and with `controls` its title and buttons. `<Playground>`'s tab
 * view shows the selected output with it; a site places any output anywhere
 * with it, or with `<paidia-output>`.
 *
 * Showing an output makes it live (`follow`): per the table of what runs
 * when, a `change` or `demand` output is produced once the engine is ready
 * and it is empty or stale. A `run` output shows "Press Run" until Run
 * fills it. Stale items stay, marked, until replaced. While it runs, the
 * indicator in its toolbar (with `controls`) names the step in its tooltip,
 * and after 5 s the time passed (docs/plan.md D106); a failure is words in the pane.
 *
 * A page's own copy of the output (`<div slot="output-<id>">`, what a build
 * writes beside the code, D86) shows in the empty pane through a named slot, so
 * what a reader saw before the element mounted stays until items replace it.
 */
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { isServer } from "@solidjs/web";
import type { MessageOverrides } from "../core/i18n.ts";
import type { OutputSnapshot } from "../protocol/index.ts";
import type { Playground } from "../core/playground.ts";
import { ItemView } from "./items.tsx";
import { linkerFor } from "./linker.ts";
import { useLanguage } from "./language.ts";
import { createMessages, MessagesContext } from "./messages.ts";
import { RemoteNotice } from "./RemoteNotice.tsx";
import { failureText, outputActivity } from "./status.ts";
import { Control } from "./toolbar/Control.tsx";
import { Indicator } from "./toolbar/Indicator.tsx";

export interface PlaygroundOutputProps {
  playground: Playground;
  /** The output's id, as the package's manifest declares it. */
  output: string;
  /** Show the output's title and its buttons (Run, Stop, Refresh). */
  controls?: boolean;
  /** `none`: no border, radius or background. */
  chrome?: "full" | "none";
  class?: string;
  /** `tabpanel` inside the tab view. */
  role?: JSX.HTMLAttributes<HTMLDivElement>["role"];
  /** The tab view's wiring: the pane's id, and the id of the tab that names it. */
  id?: string;
  labelledBy?: string;
  /** Show the consent notice for the site's remote here, when a press of Run was held back (D93). */
  notice?: boolean;
  /** Whether showing it makes it live (default true). */
  follow?: boolean;
  /** The language of the pane's words (default: the enclosing playground's, else the page's). */
  lang?: string;
  /** Texts for this pane only, over the page's catalogues (D81). */
  messages?: MessageOverrides | undefined;
}

export function PlaygroundOutput(props: PlaygroundOutputProps) {
  const pg = () => props.playground;
  const decl = () => pg().outputs.find((o) => o.id === props.output);
  const snapshot = (): OutputSnapshot => pg().output(props.output);
  const status = () => snapshot().status;
  const stale = () => pg().state.stale.includes(props.output);
  const live = createMemo(() => pg().isLive(props.output));
  // A memo: the tracked playground notifies at every change, and the same catalogue read again must not redraw the items.
  const catalog = createMemo(() => pg().catalog);
  const language = useLanguage(pg);
  const linker = createMemo(() => linkerFor(pg(), () => snapshot().firstLine));

  // A view that shows the output keeps it current (`live="shown"`).
  createEffect(
    () => ({ pg: pg(), output: props.output, follow: props.follow !== false }),
    ({ pg, output, follow }) => {
      if (!follow) return undefined;
      return pg.follow(output);
    },
  );

  // The time passed, while it runs.
  const [now, setNow] = createSignal(Date.now());
  createEffect(
    () => status() === "running",
    (running) => {
      if (!running) return undefined;
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    },
  );

  const triggers = () => decl()?.triggers ?? [];
  const runnable = () => triggers().includes("run") || triggers().includes("demand");
  const refreshable = () => triggers().includes("demand") && !triggers().includes("run");
  const loading = () => ["loading", "starting"].includes(pg().state.engine);
  const empty = () => snapshot().items.length === 0 && status() !== "running";
  const { t, watch, attrs } = createMessages({
    inherit: true,
    lang: () => props.lang,
    overrides: () => props.messages,
    source: () => pg().catalog,
  });
  const message = () => failureText(snapshot(), t);
  let root!: HTMLDivElement;
  let slot!: HTMLSlotElement;
  /** Whether the page has a copy of this output to show while the pane is empty. */
  const [slotted, setSlotted] = createSignal(false);
  onSettled(() => {
    if (isServer) return undefined;
    watch(root);
    const sync = () => setSlotted(slot.assignedNodes().length > 0);
    sync();
    slot.addEventListener("slotchange", sync);
    return () => slot.removeEventListener("slotchange", sync);
  });

  return (
    <MessagesContext value={t}>
    <div
      ref={root}
      class={["pg-output", { "pg-stale": stale(), "pg-bare": props.chrome === "none" }, props.class]}
      part="output"
      data-output={props.output}
      data-status={status()}
      lang={attrs().lang}
      dir={attrs().dir}
      id={props.id}
      role={props.role}
      {...(props.labelledBy ? { "aria-labelledby": props.labelledBy } : {})}
      aria-live="polite"
    >
      <Show when={props.notice || props.controls}>
        <RemoteNotice pg={pg()} />
      </Show>
      <Show when={props.controls && decl()}>
        <div class="pg-pane-toolbar" part="toolbar">
          <span class="pg-pane-title" part="title">
            {decl()?.title}
          </span>
          <Indicator activity={() => outputActivity(pg(), props.output, now(), t)} />
          <Show when={runnable() && !refreshable()}>
            <Control
              class="pg-run"
              part="run"
              label={t("run")}
              disabled={status() === "running" || loading()}
              busy={status() === "running" || loading()}
              act="run"
              onClick={(e) => void pg().run(props.output, { by: e }).catch(() => {})}
            />
          </Show>
          <Show when={refreshable()}>
            <Control
              class="pg-run"
              part="refresh"
              label={t("refresh")}
              disabled={status() === "running" || loading()}
              busy={status() === "running" || loading()}
              act="run"
              onClick={(e) => void pg().run(props.output, { by: e }).catch(() => {})}
            />
          </Show>
          <Show when={status() === "running"}>
            <Control
              class="pg-stop"
              part="stop"
              label={t("stop")}
              onClick={() => pg().cancel(props.output)}
            />
          </Show>
        </div>
      </Show>
      <Show when={status() === "running"}>
        <span class="pg-sr">{t("srRunning")}</span>
      </Show>
      <Show when={message()}>
        <p class={["pg-status", `pg-status-${status()}`]} part="status">
          {message()}
        </p>
      </Show>
      <slot name={`output-${props.output}`} ref={slot} hidden={!empty()} />
      <Show when={empty() && !slotted() && status() === "idle" && triggers().includes("run") && !triggers().includes("change")}>
        <p class="pg-placeholder" part="placeholder">
          {t("pressRun")}
        </p>
      </Show>
      <For each={snapshot().items}>
        {(item) => {
          // One function per item: a new one at every read would redraw it.
          const act = (action: string, args?: unknown, event?: Event) =>
            void pg()
              .act(props.output, item.id ?? "", action, args, { by: event ?? "host" })
              .catch(() => {});
          return (
            <ItemView
              item={item}
              catalog={catalog()}
              language={language()}
              linker={linker()}
              {...(!live() || !item.id ? {} : { onAction: act })}
            />
          );
        }}
      </For>
    </div>
    </MessagesContext>
  );
}
