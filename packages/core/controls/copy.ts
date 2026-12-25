/**
 * The Copy control (docs/plan.md D91, D143): the reader's press puts the code on the clipboard,
 * or, for a control that stands for an output (`<paidia-control name="copy" output="…">`), the
 * output's text, or the text of the part, of the group's outputs or of the names given (D174):
 * `itemsToText`, where an HTML, image or site kind gives the item's `text` or nothing, but a table as CSV
 * (`data/csv.ts`, D194), with no terminal control left in it (`clean`). It is disabled while there is
 * no such text. A press that copied says "Copied" (`copied`) for `ACKNOWLEDGED_MS`, in the button and
 * once in the playground's live region. It loads when a toolbar, a `<paidia-control name="copy">` or a `commandfor` button with
 * `--copy` first needs it; a page that names none pays for the name only.
 */
import { applyItems } from "../../protocol/items.ts";
import { openEscapeAt } from "../../protocol/ansi.ts";
import { itemsToText } from "../../protocol/items-text.ts";
import type { Item, KindData } from "../../protocol/outputs.ts";
import { tableCsv } from "../../data/csv.ts";
import type { Control, ControlSnapshot } from "./control.ts";
import { isReaderPress } from "../../kernel/index.ts";
import { itemsNamed } from "./named-items.ts";

/**
 * The text as the view shows it, safe to paste into a terminal: CR and CRLF become a line break,
 * and the other controls go but the tab: C0, DEL and C1. Bidi and zero-width characters stay.
 */
const clean = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\t\n]+/gu, "");

const TABLE = "application/vnd.playground.table+json";

/** An output's items as they are copied: `itemsToText`, but a table is CSV, whose cells may hold any text. */
const copiedText = (items: readonly Item[]): string =>
  applyItems([], items)
    .map((item) =>
      item.kind === TABLE ? tableCsv(item.data as KindData<typeof TABLE>) : itemsToText([item]),
    )
    .join("");

/** The text of what the control stands for, each output from a line of its own; undefined when it stands for the playground. */
const outputText = (s: ControlSnapshot): string | undefined =>
  s.output === undefined
    ? undefined
    : itemsNamed(s).reduce((before, items) => {
        const text = clean(copiedText(items));
        return before === "" || text === "" || before.endsWith("\n")
          ? before + text
          : `${before}\n${text}`;
      }, "");

/** As much of a program's text as `hasText` reads first. */
const START_LENGTH = 1024;

/** Of a kind that prints at least a line, whatever it holds: data that prints one line. */
const ONE_LINE: Readonly<Record<string, unknown>> = {
  "application/vnd.playground.tree+json": { label: "" },
  "application/vnd.playground.trace+json": { steps: [{ items: [] }] },
};

/**
 * The start of what an item prints: of a program's text some of it, cut outside an escape sequence, of a tree and
 * a trace, which may be long, one line; another item as it is. A text that grows is a new item at each notification,
 * and its start nearly always answers for it.
 */
function startOf(item: Item): Item {
  if (Object.hasOwn(ONE_LINE, item.kind)) return { kind: item.kind, data: ONE_LINE[item.kind] };
  if (item.kind !== "text/x-ansi") return item;
  const data = item.data as { stream: string; text: string };
  const start = data.text.slice(0, START_LENGTH);
  const open = openEscapeAt(start);
  return { kind: item.kind, data: { ...data, text: open < 0 ? start : start.slice(0, open) } };
}

/** Whether an item prints any text, by item: each is printed once, however often it is asked. */
const itemHasText = new WeakMap<Item, boolean>();
/** Whether an output's items print any text, by the snapshot's array. */
const outputHasText = new WeakMap<readonly Item[], boolean>();

/**
 * Whether the output the control stands for has text, without printing it: `state` runs at every
 * notification of the model, many a second while a program prints, and the whole text is built at
 * the press alone. It stops at the first item with text, and remembers each answer.
 */
function hasText(items: readonly Item[]): boolean {
  let known = outputHasText.get(items);
  if (known === undefined) {
    known = applyItems([], items).some((item) => {
      let has = itemHasText.get(item);
      if (has === undefined) {
        has = [startOf(item), item].some((it) => clean(itemsToText([it])) !== "");
        itemHasText.set(item, has);
      }
      return has;
    });
    outputHasText.set(items, known);
  }
  return known;
}

export const copy: Control = {
  name: "copy",
  messages: ["copy", "copyOutput", "copied"],
  says: ["copied"],
  state(s, t) {
    const label = t(s.acknowledged ?? (s.output === undefined ? "copy" : "copyOutput"));
    const empty = s.output !== undefined && !itemsNamed(s).some(hasText);
    return empty ? { label, disabled: true } : { label };
  },
  async press(pg, event, s) {
    // Only a press of the reader's copies; the clipboard refuses a call with no gesture anyway.
    const text = outputText(s) ?? pg.code;
    if (!isReaderPress(event) || text === "") return;
    // Plain text only: the clipboard gets no `text/html`, whatever the items were.
    await navigator.clipboard.writeText(text);
    return { said: "copied" };
  },
};
