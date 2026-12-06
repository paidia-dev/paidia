/**
 * `paidia/controls` (docs/plan.md D116): what the toolbar's buttons show and do, as data
 * without a DOM, and the words and the timing of the status indicator.
 *
 *   const run = control(pg, "run");
 *   button.textContent = run.state(translator).label;
 *   button.onclick = (event) => run.press(event);
 *   run.subscribe(() => redraw());
 */
export { BUILT_IN } from "./builtin.ts";
export {
  type BoundControl,
  type Control,
  type ControlLanguage,
  type ControlViewContext,
  type ControlViewHandle,
  type ControlSnapshot,
  type ControlState,
  control,
  controlNamed,
  controlNames,
  controlSnapshot,
  defineControl,
  LAZY_CONTROLS,
  loadControl,
  pressControl,
  type ViewFacts,
} from "./control.ts";
export { createHold, type Hold, INDICATOR_DELAY, INDICATOR_MINIMUM } from "./hold.ts";
export {
  type Activity,
  failureText,
  formatBytes,
  formatSeconds,
  NO_ACTIVITY,
  outputActivity,
  playgroundActivity,
  playgroundFailure,
  playgroundStatus,
  runningStatus,
} from "./status.ts";
