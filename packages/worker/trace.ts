// SPDX-License-Identifier: MIT OR Apache-2.0
/** The steps of a run as the item that carries them (docs/protocol.md §5.3, docs/plan.md D198). */
import {
  type Item,
  MAX_TRACE_LENGTH,
  MAX_TRACE_STEPS,
  type Range,
  TRACE_KIND,
} from "../protocol/public.ts";

/** One step of a run: what to show of it, and where in the code it is. */
export interface TraceStep {
  /** A few words that name the step (a line of the program, a rule applied). */
  title?: string;
  /** The part of the reader's code the step is about; marked there while the step is shown. */
  range?: Range;
  /** What to show: items of any kind but a trace or a file, with a kind, data, text, its language, a source and a picture's areas, and no `id`, `op`, `ref`, `actions` or `tags`. At most 16. */
  items: Pick<Item, "kind" | "data" | "text" | "lang" | "source" | "areas">[];
}

/**
 * The item of a trace: the steps, as many as the host takes (`MAX_TRACE_STEPS`, and `MAX_TRACE_LENGTH`
 * characters of JSON between them). When it leaves steps out, or when `more` says that the run has
 * steps that `steps` does not hold at all (a loop without an end, a tracer that stopped), the item says
 * so, and the page says it under the last step. Throws a `RangeError` for no steps, and for a first
 * step that is longer than the host takes: a trace has at least one.
 */
export function traceItem(steps: readonly TraceStep[], more = false): Item {
  let kept = 0;
  // The JSON of a list is its parts, a comma between them and a bracket at each end.
  let length = 2;
  for (const step of steps) {
    length += JSON.stringify(step).length + 1;
    if (kept === MAX_TRACE_STEPS || length > MAX_TRACE_LENGTH) break;
    kept++;
  }
  if (kept === 0)
    throw new RangeError(
      steps.length === 0
        ? "a trace has at least one step"
        : `the first step is longer than ${MAX_TRACE_LENGTH} characters as JSON: send less in a step`,
    );
  const rest = more || kept < steps.length;
  return {
    kind: TRACE_KIND,
    data: { steps: steps.slice(0, kept), ...(rest ? { more: true } : {}) },
  };
}
