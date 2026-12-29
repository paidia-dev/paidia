// SPDX-License-Identifier: MIT OR Apache-2.0
/** What changed between two states of a program (docs/protocol.md §5.3, docs/plan.md D256). */
import type { StateCell, StateGroup } from "../protocol/public.ts";

/**
 * `groups` with a `was` in each cell that `before`, the state one step earlier, had another value for or had not at
 * all. Groups are compared by their titles and cells by their names; cells without a name by their place, which a
 * stack counts from its bottom, so that a push changes one cell. Without `before` nothing has changed.
 */
export function stateChanges(
  groups: readonly StateGroup[],
  before?: readonly StateGroup[],
): StateGroup[] {
  if (before === undefined) return groups.map((group) => ({ ...group }));
  return groups.map((group) => {
    const key = ({ layout, cells }: StateGroup, { name }: StateCell, i: number) =>
      name ?? (layout === "stack" ? cells.length - i : i);
    const old = before.find(({ title }) => title === group.title);
    const values = new Map(old?.cells.map((cell, i) => [key(old, cell, i), cell.value]));
    return {
      ...group,
      cells: group.cells.map((cell, i) => {
        const was = values.get(key(group, cell, i)) ?? null;
        return was === cell.value ? cell : { ...cell, was };
      }),
    };
  });
}
