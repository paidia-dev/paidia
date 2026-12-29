// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A table item (docs/protocol.md §5.3, docs/plan.md D126). A row with a range links to that part of
 * the document (D188): the whole row to the pointer, its first cell with a text to the keyboard. While
 * it is wider than its place and scrolls it is a tab stop, so that the arrow keys scroll it, named by
 * its columns (D185). One of more than `PAGE_ROWS` rows is in pages and sorts by its heads (D194):
 * `long-table.ts`, a chunk of its own, which such a table is drawn with and not before, for its row of
 * buttons lies above the table. Where the chunk cannot come, the table has all its rows.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { PAGE_ROWS } from "../../data/long-table.ts";
import { oneLine } from "../../data/one-line.ts";
import { tableClasses } from "../../data/table-columns.ts";
import type { Range } from "../../protocol/index.ts";
import { tableCell } from "../../protocol/table-cell.ts";
import { h, set } from "../dom.ts";
import { createLinks } from "./links.ts";
import type { LongTable, TableData } from "./long-table.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-table.css?raw";

const LONG = { load: () => import("./long-table.ts").then((m) => m.longTable) };

const isLong = (data: TableData) => data.rows.length > PAGE_ROWS;

const view: ItemViewFactory = async (host, first, ctx) => {
  addDefaultSheet(css);
  /** What makes a table long: once one was, `null` where it could not come. */
  let pages: Awaited<ReturnType<typeof LONG.load>> | null | undefined;
  const loadPages = () =>
    LONG.load().then(
      (loaded) => {
        pages = loaded;
      },
      () => {
        pages = null;
      },
    );
  if (isLong(first.data as TableData)) await loadPages();
  const links = createLinks(ctx);
  /** The table to draw, and the one drawn: another while the chunk of the first long one loads. */
  let wanted: TableData | undefined;
  let shown: TableData | undefined;
  let classes: ReturnType<typeof tableClasses> | undefined;
  let linked = false;
  /** The rows drawn, by their places in the item. */
  let drawn: readonly number[] = [];
  let long: LongTable | undefined;
  const body = h("tbody");
  const table = h("table", { class: "pg-item pg-item-table", part: "item-table" });
  host.replaceChildren(table);
  const observer = new ResizeObserver(() => {
    const scrolls = table.scrollWidth > table.clientWidth;
    const t = ctx.translator();
    set(table, "tabindex", scrolls && 0);
    const name = oneLine(t.list((shown?.columns ?? []).filter(Boolean)));
    set(table, "aria-label", scrolls && (name || t("outputsLabel")));
  });
  const row = (cells: TableData["rows"][number], range: Range | null | undefined) => {
    const texts = cells.map((cell) => tableCell(cell, shown?.null));
    const said = texts.map((text, i) =>
      cells[i] === null && text ? h("span", { class: "pg-null" }, text) : text,
    );
    const first = range && ctx.linker ? texts.findIndex((text) => text.trim()) : -1;
    // A row stays a row to a screen reader: what is pressed is a text in it.
    const control = first >= 0 ? h("span", {}, said[first]) : undefined;
    const tr = h(
      "tr",
      {},
      ...said.map((text, i) =>
        h("td", { class: classes?.cell(i, texts[i] ?? "") }, i === first ? control : text),
      ),
    );
    if (range && control) links.add(tr, range, control);
    return tr;
  };
  const draw = (places: readonly number[]) => {
    drawn = places;
    links.clear();
    body.replaceChildren(
      ...places.flatMap((i) => {
        const cells = shown?.rows[i];
        return cells ? [row(cells, shown?.ranges?.[i])] : [];
      }),
    );
    links.refresh();
    // Observed anew, it is measured when it is next laid out, though its box stays as it was.
    observer.disconnect();
    observer.observe(table);
  };
  const show = (data: TableData) => {
    shown = data;
    linked = !!ctx.linker;
    const now = tableClasses(data);
    classes = now;
    const heads = data.columns.map((c, i) => h("th", { scope: "col", class: now.head(i) }, c));
    table.replaceChildren(h("thead", {}, h("tr", {}, ...heads)), body);
    if (pages && isLong(data)) {
      long ??= pages(table, draw);
      long.update(data, ctx.translator());
      table.before(long.bar);
      return;
    }
    long?.bar.remove();
    long = undefined;
    draw(data.rows.map((_, i) => i));
  };
  return {
    update(item) {
      const data = item.data as TableData;
      // The page names a table whose columns have no names.
      set(table, "lang", data.columns.some(Boolean) ? item.lang : undefined);
      set(body, "lang", item.lang);
      if (data !== wanted) {
        wanted = data;
        if (pages !== undefined || !isLong(data)) show(data);
        else void loadPages().then(() => wanted === data && show(data));
        return;
      }
      if (data !== shown) return;
      long?.update(data, ctx.translator());
      if (linked === !!ctx.linker) return links.refresh();
      linked = !!ctx.linker;
      draw(drawn);
    },
    destroy() {
      wanted = undefined;
      observer.disconnect();
      host.replaceChildren();
    },
  };
};

export default view;
