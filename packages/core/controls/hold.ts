/**
 * When the toolbar's indicator shows (docs/plan.md D106): a short wait never
 * flashes it, and what it shows stays for a minimum time. A failure shows at
 * once and stays until the activity changes. Plain timers, no framework.
 */
import { type Activity, NO_ACTIVITY } from "./status.ts";

/**
 * The delay before a busy indicator shows, in ms. Below one second a reader
 * keeps their flow without feedback (Nielsen Norman Group's response-time
 * limits) and Spectrum shows a pending spinner after one second; the Run
 * button is disabled and `aria-busy` at once, so the ring may wait.
 */
export const INDICATOR_DELAY_MS = 500;
/** How long a shown busy indicator stays at least, in ms: long enough to read as a state, not a blink. */
export const INDICATOR_MINIMUM_MS = 600;

export interface Hold {
  /** The activity as it is now. */
  set(activity: Activity): void;
  /** Cancels what is waiting. */
  dispose(): void;
}

/**
 * Calls `show` with what the indicator should draw. `delayMs` and `minimumMs`
 * default to `INDICATOR_DELAY_MS` and `INDICATOR_MINIMUM_MS`.
 */
export function createHold(
  show: (activity: Activity) => void,
  { delayMs = INDICATOR_DELAY_MS, minimumMs = INDICATOR_MINIMUM_MS } = {},
): Hold {
  let shown: Activity = NO_ACTIVITY;
  let shownAt = 0;
  let enter: ReturnType<typeof setTimeout> | undefined;
  let leave: ReturnType<typeof setTimeout> | undefined;
  let pending: Activity | undefined;

  const cancel = () => {
    clearTimeout(enter);
    clearTimeout(leave);
    enter = leave = undefined;
    pending = undefined;
  };
  const draw = (activity: Activity) => {
    if (
      activity.kind === shown.kind &&
      activity.text === shown.text &&
      activity.fraction === shown.fraction
    )
      return;
    if (shown.kind !== "busy" && activity.kind === "busy") shownAt = Date.now();
    shown = activity;
    show(activity);
  };

  return {
    set(activity) {
      if (activity.kind === "failed") {
        cancel();
        draw(activity);
      } else if (activity.kind === "busy") {
        clearTimeout(leave);
        leave = undefined;
        if (shown.kind === "busy") draw(activity);
        else {
          if (shown.kind === "failed") draw(NO_ACTIVITY);
          pending = activity;
          enter ??= setTimeout(() => {
            enter = undefined;
            if (pending) draw(pending);
            pending = undefined;
          }, delayMs);
        }
      } else {
        clearTimeout(enter);
        enter = undefined;
        pending = undefined;
        if (shown.kind !== "busy") {
          if (shown.kind !== "none") draw(NO_ACTIVITY);
          return;
        }
        const wait = minimumMs - (Date.now() - shownAt);
        if (wait <= 0) draw(NO_ACTIVITY);
        else
          leave ??= setTimeout(() => {
            leave = undefined;
            draw(NO_ACTIVITY);
          }, wait);
      }
    },
    dispose: cancel,
  };
}
