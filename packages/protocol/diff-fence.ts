// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The code of a `diff` fence (docs/plan.md D90): lines that begin with `+` (inserted) or `-`
 * (deleted), the others with one space (kept). The playground runs the "after" text: the kept
 * and inserted lines, the sign taken off; the inserted lines are marked `ins`; the deleted lines
 * are not part of the code, and an editor shows each above the line it stood before. A line
 * with no sign at all (an empty one) is kept as it is. Pure: no DOM, no I/O.
 */
import type { Marker } from "./fence.ts";

/** A deleted line, and the line of the code it is shown above (counted from 1; one past the last when it ended the text). */
export interface RemovedLine {
  before: number;
  text: string;
}

export interface SplitDiff {
  /** The "after" text. */
  code: string;
  /** The inserted lines, as `ins` markers over runs of lines. */
  markers: Marker[];
  removed: RemovedLine[];
}

/** The "after" text of a `diff` fence's code, its `ins` markers and its deleted lines. */
export function splitDiff(text: string): SplitDiff {
  const code: string[] = [];
  const markers: Marker[] = [];
  const removed: RemovedLine[] = [];
  let run: [number, number] | undefined;
  const close = () => {
    if (run) markers.push({ lines: run, type: "ins" });
    run = undefined;
  };
  for (const line of text.split("\n")) {
    const sign = line[0];
    if (sign === "-") {
      close();
      removed.push({ before: code.length + 1, text: line.slice(1) });
      continue;
    }
    code.push(sign === "+" || sign === " " ? line.slice(1) : line);
    if (sign === "+") run = run ? [run[0], code.length] : [code.length, code.length];
    else close();
  }
  close();
  return { code: code.join("\n"), markers, removed };
}
