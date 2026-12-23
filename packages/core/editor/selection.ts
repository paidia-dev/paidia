/**
 * The selection after an edit that replaces all of what is selected, as the page's or somebody else's
 * may. CodeMirror moves the two ends of a range towards each other there, and so past each other
 * (`SelectionRange.map`, @codemirror/state 6.7): the next letter then takes the new text's place, or throws.
 */
import { EditorSelection, Transaction } from "@codemirror/state";

/**
 * `transactions`, and one more if they leave a range with its ends turned round: it becomes a cursor in
 * front of the new text. Outside the history, which has no edit of the reader's to take back here.
 */
export function upright(transactions: readonly Transaction[]): readonly Transaction[] {
  const state = transactions.at(-1)?.state;
  if (!state || state.selection.ranges.every(({ from, to }) => from <= to)) return transactions;
  const ranges = state.selection.ranges.map((range) =>
    range.from <= range.to ? range : EditorSelection.cursor(range.to),
  );
  const mended = state.update({
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    annotations: Transaction.addToHistory.of(false),
    filter: false,
  });
  return [...transactions, mended];
}
