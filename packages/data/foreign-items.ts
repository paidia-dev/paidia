// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which items a foreign run made (docs/plan.md D225): the mark that a playground puts on each, and the question
 * whether a list has one. Apart from the snapshot, whose validators a pane of the page's items does not need.
 */
import { type Item, type Trace, TRACE_KIND } from "../protocol/outputs.ts";

/**
 * The mark on an item that a foreign run made (docs/plan.md D225): a playground puts it on each item, also of a
 * trace's steps, that a share link's program or a foreign package gave. A page that hands bare items on hands the mark
 * on too, so nothing it says of them later makes them the site's. It is a symbol: a spread copy and a framework's
 * proxy keep it; JSON and `structuredClone` do not (keep the snapshot, whose `foreign` is data). It is in the
 * global registry, so that two copies of the framework on a page read each other's.
 */
const FOREIGN = Symbol.for("paidia.foreign");

const mark = <I extends object>(item: I): I =>
  FOREIGN in item ? item : { ...item, [FOREIGN]: true };

/** The items, each marked, a trace's with those of its steps; one that is marked already stays itself. */
export const markForeign = (items: readonly Item[]): Item[] =>
  items.map((item) => {
    if (FOREIGN in item || item.kind !== TRACE_KIND) return mark(item);
    const data = item.data as Trace;
    const steps = data.steps.map((step) => ({ ...step, items: step.items.map(mark) }));
    return mark({ ...item, data: { ...data, steps } });
  });

const marked = (item: unknown): boolean =>
  typeof item === "object" && item !== null && FOREIGN in item;

/** The items of a trace's steps, of whatever shape a page gave: none where `item` is no trace. */
function stepItems(item: unknown): unknown[] {
  const { kind, data } = (item ?? {}) as { kind?: unknown; data?: { steps?: unknown } | null };
  if (kind !== TRACE_KIND || !Array.isArray(data?.steps)) return [];
  return data.steps.flatMap((step: { items?: unknown } | null) =>
    Array.isArray(step?.items) ? step.items : [],
  );
}

/**
 * Whether a foreign run made any of these, or an item of a trace's step among them: a page that builds a
 * trace anew around such steps has not made them its own.
 */
export const anyForeign = (items: readonly unknown[]): boolean =>
  items.some((item) => marked(item) || stepItems(item).some(marked));
