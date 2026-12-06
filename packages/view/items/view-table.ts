// SPDX-License-Identifier: MIT OR Apache-2.0
/** A table item (docs/protocol.md §5.3, docs/plan.md D126). */
import type { KindData } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import type { ItemViewFactory } from "./types.ts";

const view: ItemViewFactory = (host) => {
  let shown: unknown;
  const table = h("table", { class: "pg-item pg-item-table", part: "item-table" });
  host.replaceChildren(table);
  return {
    update(item) {
      if (item.data === shown) return;
      shown = item.data;
      const { columns, rows } = item.data as KindData<"application/vnd.playground.table+json">;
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
    },
    destroy: () => table.remove(),
  };
};

export default view;
