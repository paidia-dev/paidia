/**
 * The stepper's side that needs no CodeMirror (docs/plan.md D95): the `steps` feature's `lines`
 * part, which draws the checked lines on the `plain` field and the static code, and the sheet the
 * editor's part shares. A chunk of its own.
 *
 * - **Lines.** Each line that holds checked code wears `pg-checked`: the tint and a solid bar at
 *   its start. The rung draws the lines again on each change, and the part marks them again.
 * - Escape stays the field's (D120): on these rungs the reader leaves stepping with the controls.
 */
import type { CodeLines, Disposer, FeatureHost, LinesContext } from "../model/feature.ts";
import type { ModelSnapshot, StepsKeys } from "../model/types.ts";
import { addDefaultSheet, sheetOf } from "../styles.ts";
import css from "./stepper.css?raw";

/** The `steps` feature's keys of the snapshot: there once it is installed (D117), as its parts are. */
export const stepsOf = (snapshot: ModelSnapshot): StepsKeys =>
  snapshot as ModelSnapshot & StepsKeys;

let sheet: CSSStyleSheet | undefined;

/** Adds the stepper's sheet to every root with the default look, once a page. */
export function stepperSheet(): void {
  sheet ??= sheetOf(css);
  addDefaultSheet(sheet);
}

/** Marks `element` as a checked line, or not: the tint, and the bar at its start. */
const mark = (element: HTMLElement, on: boolean) => {
  element.classList.toggle("pg-checked", on);
  element.classList.toggle("pg-checked-line", on);
};

/** The `lines` part of the `steps` feature for one playground. */
export function stepperLines(
  host: FeatureHost,
): (lines: CodeLines, context: LinesContext) => Disposer {
  return (lines) => {
    stepperSheet();
    // The last line that holds checked code: the line it ends on, unless it ends at that line's start.
    const last = host.model.select((s) => {
      const end = stepsOf(s).checked?.end;
      return end === undefined ? -1 : end.character === 0 ? end.line - 1 : end.line;
    });
    let marked: readonly HTMLElement[] = [];
    const draw = () => {
      for (const element of marked) mark(element, false);
      marked = lines.elements().slice(0, last.get() + 1);
      for (const element of marked) mark(element, true);
    };
    draw();
    const offLines = lines.onChange(draw);
    const offChecked = last.subscribe(draw);
    return () => {
      offLines();
      offChecked();
      for (const element of marked) mark(element, false);
    };
  };
}
