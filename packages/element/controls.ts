/**
 * `@paidia/core/controls` (docs/plan.md D116): the toolbar's controls as data without a DOM, for a site
 * whose own components draw them, and `defineControl` for its own, listed by hand (D150). The logic is
 * `core/controls`, whose entry the elements' views share; this one is the export and, built, the file
 * a page with no bundler imports.
 */
export {
  type Acknowledgement,
  acknowledgement,
  type BoundControl,
  type Control,
  type ControlSnapshot,
  type ControlState,
  type ControlViewContext,
  type ControlViewHandle,
  control,
  defineControl,
  failureText,
  isKept,
  isReaderPress,
  loadControl,
  onAcknowledgement,
  playgroundStatus,
  type PressResult,
  pressControl,
  type ViewFacts,
} from "../core/controls/index.ts";
