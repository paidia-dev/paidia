/**
 * The controls, for the views and for `@paidia/core/controls`, which exports a part of it
 * (`element/controls.ts`; docs/plan.md D116, D143, D150): what the toolbar's buttons show and do, as data
 * without a DOM, what a press says back (`acknowledgement`), and the words and the timing of the
 * status indicator, and `isReaderPress(event)`: the kernel's verdict on whether an event is the
 * reader's press, for a control that acts on the page (D153).
 *
 *   const run = control(pg, "run");
 *   button.textContent = run.state(translator).label;
 *   button.onclick = (event) => run.press(event);
 *   run.subscribe(() => redraw());
 */
export {
  ACKNOWLEDGED_MS,
  type Acknowledgement,
  acknowledgement,
  type BoundControl,
  type Control,
  type ControlViewContext,
  type ControlViewHandle,
  type ControlSnapshot,
  type ControlState,
  control,
  controlNamed,
  controlNames,
  controlSnapshot,
  defineControl,
  isBuiltIn,
  type KeyedControl,
  keyed,
  keyOf,
  loadControl,
  onAcknowledgement,
  onKeyed,
  type PressResult,
  pressControl,
  type ViewFacts,
} from "./control.ts";
export { createHold, type Hold, INDICATOR_DELAY_MS, INDICATOR_MINIMUM_MS } from "./hold.ts";
export { isReaderPress } from "../../kernel/index.ts";
export {
  type Activity,
  failureText,
  formatBytes,
  formatSeconds,
  isKept,
  NO_ACTIVITY,
  outputActivity,
  playgroundActivity,
  playgroundFailure,
  playgroundNotice,
  playgroundStatus,
  runningStatus,
} from "./status.ts";
