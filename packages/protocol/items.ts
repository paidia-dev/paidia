// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An output's items as the host shows them (docs/protocol.md §5.3): an item
 * appends, unless it names an `id` already shown with `op: "replace"` (it
 * takes that place) or `op: "clear"` (that item goes). What a program prints
 * in pieces is one text (`joined`, D177). Every reader of items goes through
 * `applyItems`: the page, a static copy, Copy, the conformance kit.
 */
import type { Id } from "./jsonrpc.ts";
import { checkItem, type Item } from "./outputs.ts";

/**
 * The request and the raw items of a `playground/items` notification's
 * params, or undefined if they are not that shape. The items are not yet
 * checked (`checkItem`).
 */
export function streamedItems(params: unknown): { request: Id; items: unknown[] } | undefined {
  if (typeof params !== "object" || params === null) return undefined;
  const { request, items } = params as { request?: unknown; items?: unknown };
  if (typeof request !== "number" && typeof request !== "string") return undefined;
  return Array.isArray(items) ? { request, items } : undefined;
}

/** The kinds whose `data` has a `text` that is drawn as it is. */
const HAS_TEXT: ReadonlySet<unknown> = /* @__PURE__ */ new Set([
  "text/x-ansi",
  "application/vnd.playground.code+json",
]);

/**
 * How many lines end in the texts of `items`, which nothing has checked: what a program prints, a
 * `code` item's text, and the `text` that stands for an item of any kind. No other data counts.
 */
export function linesIn(items: readonly unknown[]): number {
  let lines = 0;
  const count = (text: unknown) => {
    if (typeof text !== "string") return;
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) lines++;
  };
  for (const item of items) {
    const { kind, data, text } = Object(item) as Record<string, unknown>;
    if (kind === "text/plain") count(data);
    else if (HAS_TEXT.has(kind)) count((Object(data) as { text?: unknown }).text);
    count(text);
  }
  return lines;
}

/** The members of an item that only prints; any other (one a later version adds too) sets it apart. */
const PRINTS: ReadonlySet<string> = /* @__PURE__ */ new Set(["kind", "data", "op"]);

/** The stream and the text of a `text/x-ansi` item that only prints; undefined for any other. */
function pieceOf(item: Item | undefined): { stream: string; text: string } | undefined {
  if (item?.kind !== "text/x-ansi" || (item.op ?? "append") !== "append") return undefined;
  if (Object.entries(item).some(([name, value]) => value !== undefined && !PRINTS.has(name)))
    return undefined;
  const { stream, text } = (item.data ?? {}) as { stream?: unknown; text?: unknown };
  return typeof stream === "string" && typeof text === "string" ? { stream, text } : undefined;
}

/**
 * Two neighbours as the one item they read as, where both only print, on the same stream; undefined
 * where they stay apart. The text is as if sent at once, a character or an escape sequence cut
 * between the two included.
 */
function joined(before: Item | undefined, after: Item | undefined): Item | undefined {
  const a = pieceOf(before);
  const b = a && pieceOf(after);
  if (!b || a.stream !== b.stream) return undefined;
  return { kind: "text/x-ansi", data: { stream: a.stream, text: a.text + b.text } };
}

/**
 * The items shown after applying `incoming` to `shown`, as a new array. An item that only prints
 * joins the one it follows on the same stream (`joined`); applied again to its own result, nothing
 * changes.
 */
export function applyItems(shown: readonly Item[], incoming: readonly Item[]): Item[] {
  const out = [...shown];
  for (const item of incoming) {
    const at = item.id === undefined ? -1 : out.findIndex((s) => s.id === item.id);
    if (item.op === "clear") {
      if (at < 0) continue;
      out.splice(at, 1);
      // What it stood between are neighbours now.
      const one = at > 0 ? joined(out[at - 1], out[at]) : undefined;
      if (one) out.splice(at - 1, 2, one);
    } else if (item.op === "replace" && at >= 0) out[at] = item;
    else {
      const one = joined(out.at(-1), item);
      if (one) out[out.length - 1] = one;
      else out.push(item);
    }
  }
  return out;
}

/** The `ref`s of items no longer shown, for `playground/release`. */
export function releasedRefs(before: readonly Item[], after: readonly Item[]): string[] {
  const kept = new Set(after.flatMap((i) => (i.ref === undefined ? [] : [i.ref])));
  return before.flatMap((i) => (i.ref !== undefined && !kept.has(i.ref) ? [i.ref] : []));
}

/** What `validateItems` found wrong, where. */
export interface ItemIssue {
  /** `items[3]`, or `items[3].data.rows`. */
  path: string;
  message: string;
}

export type ItemsCheck =
  | { ok: true; items: Item[]; errors: [] }
  | { ok: false; items: Item[]; errors: ItemIssue[] };

/**
 * Checks untrusted items as a host does (`checkItem`): each item's shape and
 * its data against its kind. `items` holds the valid ones, in order; `errors`
 * names each invalid one, which is dropped.
 */
export function validateItems(value: unknown, path = "items"): ItemsCheck {
  if (!Array.isArray(value))
    return { ok: false, items: [], errors: [{ path, message: "expected an array" }] };
  const items: Item[] = [];
  const errors: ItemIssue[] = [];
  value.forEach((raw: unknown, i) => {
    const checked = checkItem(raw);
    if (typeof checked === "string") errors.push({ path: `${path}[${i}]`, message: checked });
    else items.push(checked);
  });
  return errors.length === 0 ? { ok: true, items, errors: [] } : { ok: false, items, errors };
}
