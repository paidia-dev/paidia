/**
 * What a toolbar item may use of the playground view it is in (docs/plan.md
 * D81): the model, and the few facts of the view the items share. Each item is
 * a file of its own in this directory and takes this as its one prop.
 */
import type { Keymap } from "../../core/editor.ts";
import type { Playground } from "../../core/playground.ts";
import type { Activity } from "../../core/controls/index.ts";

/** The built-in toolbar items. */
export type ToolbarItem = "run" | "stop" | "reset" | "examples" | "keymap";

/** An example the page offers in the toolbar's menu. */
export interface ExampleEntry {
  id: string;
  label: string;
  code: string;
}

export interface ToolbarContext {
  /** The model, tracked: reads in a Solid scope re-run when it changes. */
  pg: Playground;
  /** The model itself. */
  model: Playground;
  /** The `language` the view was given: the name shown before the package loads. */
  language: () => string | undefined;
  /** The `keymap` the view was given. */
  keymap: () => Keymap | undefined;
  /** The element that holds the editor. */
  host: () => HTMLElement;
  /** The outputs Run produces (D56). */
  runOutputs: () => Playground["outputs"];
  /** Whether the package can run code; a check-only one just activates its server. */
  runs: () => boolean;
  running: () => boolean;
  loading: () => boolean;
  /** What the indicator beside Run reflects now (D106). */
  activity: () => Activity;
  /** Called with what the indicator draws (after its delay and minimum). */
  onIndicator?: (activity: Activity) => void;
  /** Shows the tab Run fills: the selected one if Run produces it, else the first. */
  showRunTab: () => void;
  /** The examples menu's entries. */
  examples: () => readonly ExampleEntry[];
  /** Called with the example chosen, instead of replacing the code. */
  onExample: () => ((example: ExampleEntry) => void) | undefined;
}

/** What each toolbar item component takes. */
export interface ToolbarItemProps {
  ctx: ToolbarContext;
}
