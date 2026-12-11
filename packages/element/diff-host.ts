/**
 * What a `diff` host needs of its element (docs/plan.md D90): the "after" text and the marks
 * and deleted lines that come from its signs. A module of its own, loaded by a playground that
 * carries `diff`; any other never downloads it.
 */
import { type RemovedLine, splitDiff } from "../data/diff-fence.ts";
import type { Marker } from "../data/fence.ts";

/** The code the model runs: the kept and inserted lines of the fence, the signs off. */
export const afterText = (text: string): string => splitDiff(text).code;

/** The page's `markers` and the fence's inserted lines as one list, with the deleted lines. */
export function withDiff(
  given: string | readonly Marker[] | undefined | null,
  text: string,
): { markers: string | readonly Marker[] | undefined; removed: readonly RemovedLine[] } {
  const { markers: inserted, removed } = splitDiff(text);
  const markers =
    typeof given === "string" || given === undefined || given === null
      ? [given, ...inserted.map((m) => ("lines" in m ? `ins={${m.lines[0]}-${m.lines[1]}}` : ""))]
          .filter(Boolean)
          .join(" ") || undefined
      : [...given, ...inserted];
  return { markers, removed };
}
