/**
 * The status indicator (docs/plan.md D106): one small ring on the Run button's
 * line for what used to be a line above the code. Its box is always there, so
 * the toolbar never changes size; it draws only after a short delay and stays
 * a minimum time (`createHold` in `paidia/controls`), so a quick download shows nothing and a slow one
 * does not blink. Its words are its accessible name and its tooltip, and the
 * view's live region says them; a failure is a cross in the error colour.
 * An inline SVG with presentation attributes, `currentColor` and no file: the
 * page's policy needs no allowance. Part `indicator`; `docs/styling.md`.
 */
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { type Activity, createHold, NO_ACTIVITY } from "../../core/controls/index.ts";

/** The shortest arc, in percent of the ring: 0 % still reads as a ring that turns, not a dot, with round caps too. */
const MINIMUM_ARC = 10;

export function Indicator(props: {
  /** What is going on now; the indicator holds it back and forward by its own rules. */
  activity: () => Activity;
  /** Called with what the indicator draws, for the host's `busy` and `problem` states. */
  onShown?: (activity: Activity) => void;
}) {
  const [shown, setShown] = createSignal<Activity>(NO_ACTIVITY);
  const hold = createHold((activity) => {
    setShown(activity);
    props.onShown?.(activity);
  });
  onCleanup(() => hold.dispose());
  createEffect(
    () => props.activity(),
    (activity) => hold.set(activity),
  );
  const kind = () => shown().kind;
  const known = () => shown().fraction;
  const percent = () => Math.round(100 * (known() ?? 0));
  /** Idle: out of the accessibility tree. Busy: a progress bar (with its value when known). Failed: an image with the words. */
  const semantics = (): JSX.HTMLAttributes<HTMLSpanElement> => {
    if (kind() === "none") return { "aria-hidden": "true" as const };
    const name = { "aria-label": shown().text, title: shown().text };
    if (kind() === "failed") return { role: "img" as const, ...name };
    return known() === undefined
      ? { role: "progressbar" as const, ...name }
      : {
          role: "progressbar" as const,
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "aria-valuenow": percent(),
          ...name,
        };
  };
  return (
    <span
      class="pg-indicator"
      part="indicator"
      data-state={kind()}
      data-determinate={known() === undefined ? undefined : ""}
      {...semantics()}
    >
      <Show when={kind() !== "none"}>
        <svg class="pg-indicator-svg" viewBox="0 0 16 16" aria-hidden="true">
          <Show
            when={kind() === "busy"}
            fallback={
              <path
                class="pg-indicator-cross"
                part="indicator-cross"
                d="M4.5 4.5l7 7m0-7l-7 7"
                fill="none"
                stroke-width="2"
                stroke-linecap="round"
              />
            }
          >
            <circle
              class="pg-indicator-track"
              part="indicator-track"
              cx="8"
              cy="8"
              r="6.5"
              fill="none"
              stroke-width="2"
            />
            <circle
              class="pg-indicator-arc"
              part="indicator-arc"
              cx="8"
              cy="8"
              r="6.5"
              fill="none"
              stroke-width="2"
              pathLength="100"
              stroke-dasharray={`${known() === undefined ? 28 : Math.max(MINIMUM_ARC, percent())} 100`}
              transform="rotate(-90 8 8)"
            />
          </Show>
        </svg>
      </Show>
    </span>
  );
}
