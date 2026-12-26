// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * What a table of more than `PAGE_ROWS` rows has beside its rows (docs/plan.md D194): pages, turned in
 * a row above the table, where the buttons stay in their place however tall a page is, and heads
 * that sort. A press on a head sorts the whole table by its column, a second turns the order round, a
 * third gives the program's order back, which may mean something. Numbers are sorted as numbers only
 * where a column holds nothing else; an empty cell, one without a value or with an empty text, counts for
 * neither and comes last both ways. The rows are drawn by the table's view, by their place among the item's,
 * so what belongs to a row stays with it.
 *
 * What the reader chose stays when the program sends the table anew with the same columns.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import { PAGE_ROWS } from "../../data/long-table.ts";
import { NUMERAL } from "../../data/numeral.ts";
import type { KindData } from "../../protocol/index.ts";
import { buttonNames, h, set, setText } from "../dom.ts";
import css from "./long-table.css?raw";

/** Beside the head sorted by: up, and by the sheet turned round for a column sorted down. */
const SIGN = "\u25b2";

export type TableData = KindData<"application/vnd.playground.table+json">;

/** A column the reader sorts by. */
interface Sorted {
  readonly column: number;
  readonly down: boolean;
}

/** The places of `rows` in the order of a column. The sort is stable: equal cells keep the program's order. */
export function sortedRows(
  rows: TableData["rows"],
  { column, down }: Sorted,
  locale: string,
): number[] {
  const cells = rows.map((row) => (row[column] === "" ? null : (row[column] ?? null)));
  const numbers = cells.every(
    (cell) => cell === null || typeof cell === "number" || NUMERAL.test(String(cell)),
  );
  const order = rows.map((_, i) => i);
  const sorted = <T>(values: readonly (T | null)[], compare: (a: T, b: T) => number) =>
    order.sort((a, b) => {
      const [x, y] = [values[a] as T | null, values[b] as T | null];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return down ? compare(y, x) : compare(x, y);
    });
  return numbers
    ? sorted<number>(
        cells.map((cell) => (cell === null ? null : Number(cell))),
        (a, b) => a - b,
      )
    : sorted<string>(
        cells.map((cell) => (cell === null ? null : String(cell))),
        new Intl.Collator(locale).compare,
      );
}

export interface LongTable {
  /** The row above the table. */
  readonly bar: HTMLElement;
  /** Draws the page the reader is at, and the words. */
  update(data: TableData, t: Translator): void;
}

/** `table` has its head; `draw` puts the rows at these places in its body. */
export function longTable(
  table: HTMLTableElement,
  draw: (places: readonly number[]) => void,
): LongTable {
  addDefaultSheet(css);
  let data: TableData | undefined;
  let t: Translator;
  let page = 0;
  let by: Sorted | undefined;
  let order: readonly number[] = [];
  const count = h("span", { role: "status" });
  const turn = (step: -1 | 1) =>
    h("button", {
      type: "button",
      ...buttonNames("action"),
      onclick: () => {
        if (!data?.rows[(page + step) * PAGE_ROWS]) return;
        page += step;
        show();
      },
    });
  const [previous, next] = [turn(-1), turn(1)];
  const bar = h("div", { class: "pg-table-bar", part: "table-pages" }, count, previous, next);

  /** The page's rows, and where it is. */
  const show = () => {
    const from = page * PAGE_ROWS;
    draw(order.slice(from, from + PAGE_ROWS));
    say();
  };
  const say = () => {
    const from = page * PAGE_ROWS;
    const to = Math.min(from + PAGE_ROWS, order.length);
    setText(count, t("tableRows", { from: from + 1, to, total: order.length }));
    setText(previous, t("tablePrevious"));
    setText(next, t("tableNext"));
    // Not `disabled`, which would take the focus from the reader at the last page.
    set(previous, "aria-disabled", from === 0 && "true");
    set(next, "aria-disabled", to === order.length && "true");
  };
  const arrange = () => {
    const rows = data?.rows ?? [];
    order = by ? sortedRows(rows, by, t.locale) : rows.map((_, i) => i);
    [...table.querySelectorAll("th")].forEach((head, column) => {
      const way = by?.down ? "descending" : "ascending";
      set(head, "aria-sort", by?.column === column && way);
    });
  };
  const sort = (column: number) => {
    by =
      by?.column !== column
        ? { column, down: false }
        : by.down
          ? undefined
          : { column, down: true };
    page = 0;
    arrange();
    show();
  };
  /** Each head with a name is a button; the table's view wrote them as text. */
  const heads = () => {
    [...table.querySelectorAll("th")].forEach((head, column) => {
      if (!head.textContent?.trim()) return;
      const words = [...head.childNodes];
      const button = h("button", {
        type: "button",
        ...buttonNames("table-sort"),
        onclick: () => sort(column),
      });
      button.append(...words, h("span", { "aria-hidden": "true" }, SIGN));
      head.append(button);
    });
  };

  return {
    bar,
    update(now, translator) {
      const words = t !== translator;
      t = translator;
      if (now === data) {
        if (words) say();
        return;
      }
      if (JSON.stringify(now.columns) !== JSON.stringify(data?.columns)) by = undefined;
      data = now;
      page = Math.min(page, Math.ceil(now.rows.length / PAGE_ROWS) - 1);
      heads();
      arrange();
      show();
    },
  };
}
