// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A table item (docs/protocol.md §5.3, docs/plan.md D126). A row with a range links to that part of
 * the document (D188): the whole row to the pointer, its first cell with a text to the keyboard. While it is wider than its place and
 * scrolls it is a tab stop, so that the arrow keys scroll it, named by its columns (D185).
 */
import { oneLine } from "../../data/one-line.ts";
import type { KindData, Range } from "../../protocol/index.ts";
import { h, set } from "../dom.ts";
import { createLinks } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";

const view: ItemViewFactory = (host, _first, ctx) => {
  const links = createLinks(ctx);
  let shown: unknown;
  let linked = false;
  const table = h("table", { class: "pg-item pg-item-table", part: "item-table" });
  host.replaceChildren(table);
  let columns: readonly string[] = [];
  const observer = new ResizeObserver(() => {
    const scrolls = table.scrollWidth > table.clientWidth;
    const t = ctx.translator;
    set(table, "tabindex", scrolls && 0);
    const name = oneLine(t.list(columns.filter(Boolean)));
    set(table, "aria-label", scrolls && (name || t("outputsLabel")));
  });
  const row = (cells: readonly unknown[], range: Range | null | undefined) => {
    const texts = cells.map((cell) => (cell === null ? "" : String(cell)));
    const first = range && ctx.linker ? texts.findIndex((text) => text.trim()) : -1;
    // A row stays a row to a screen reader: what is pressed is a text in it.
    const control = first >= 0 ? h("span", {}, texts[first]) : undefined;
    const tr = h("tr", {}, ...texts.map((text, i) => h("td", {}, i === first ? control : text)));
    if (range && control) links.add(tr, range, control);
    return tr;
  };
  return {
    update(item) {
      if (item.data === shown && linked === !!ctx.linker) return links.refresh();
      shown = item.data;
      linked = !!ctx.linker;
      const { rows, ranges, ...data } =
        item.data as KindData<"application/vnd.playground.table+json">;
      columns = data.columns;
      links.clear();
      table.replaceChildren(
        h("thead", {}, h("tr", {}, ...columns.map((c) => h("th", { scope: "col" }, c)))),
        h("tbody", {}, ...rows.map((cells, i) => row(cells, ranges?.[i]))),
      );
      links.refresh();
      // Observed anew, it is measured when it is next laid out, though its box stays as it was.
      observer.disconnect();
      observer.observe(table);
    },
    destroy() {
      observer.disconnect();
      table.remove();
    },
  };
};

export default view;
