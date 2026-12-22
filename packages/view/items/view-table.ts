// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A table item (docs/protocol.md §5.3, docs/plan.md D126). While it is wider than its place and
 * scrolls it is a tab stop, so that the arrow keys scroll it, named by its columns (D185).
 */
import { oneLine } from "../../data/one-line.ts";
import type { KindData } from "../../protocol/index.ts";
import { h, set } from "../dom.ts";
import type { ItemViewFactory } from "./types.ts";

const view: ItemViewFactory = (host, _first, ctx) => {
  let shown: unknown;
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
  return {
    update(item) {
      if (item.data === shown) return;
      shown = item.data;
      const { rows, ...data } = item.data as KindData<"application/vnd.playground.table+json">;
      columns = data.columns;
      table.replaceChildren(
        h("thead", {}, h("tr", {}, ...columns.map((c) => h("th", { scope: "col" }, c)))),
        h(
          "tbody",
          {},
          ...rows.map((row) =>
            h("tr", {}, ...row.map((cell) => h("td", {}, cell === null ? "" : String(cell)))),
          ),
        ),
      );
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
