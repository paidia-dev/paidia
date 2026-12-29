// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The state of a program (docs/protocol.md §5.3, docs/plan.md D256): its groups beside each other, each a list of
 * named values in columns, or one on the other as a stack. A value that has changed stands out, with what it was
 * struck out after it. A cell with a range links to that part of the document, as a table's row does:
 * the whole cell to the pointer, its value to the keyboard.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { stateGroupClass } from "../../data/state-class.ts";
import type { State, StateCell } from "../../protocol/index.ts";
import { h, set } from "../dom.ts";
import { createLinks } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-state.css?raw";

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  const root = h("div", { class: "pg-item pg-item-state", part: "item-state" });
  host.replaceChildren(root);
  let shown: unknown;
  let linked = false;

  const cellOf = ({ name, value, was, note, range }: StateCell) => {
    const changed = was !== undefined;
    const said = h(changed ? "strong" : "span", { class: "pg-state-value" }, value);
    const li = h(
      "li",
      { class: `pg-state-cell${changed ? " pg-state-changed" : ""}`, part: "state-cell" },
      name ? h("span", { class: "pg-state-name" }, name) : null,
      said,
      note ? h("span", { class: "pg-state-note" }, note) : null,
      was ? h("del", { class: "pg-state-was" }, was) : null,
    );
    links.add(li, range, said);
    return li;
  };

  return {
    update(item) {
      set(root, "lang", item.lang);
      if (item.data === shown && linked === !!ctx.linker) return links.refresh();
      shown = item.data;
      linked = !!ctx.linker;
      links.clear();
      root.replaceChildren(
        ...(item.data as State).groups.map((group) =>
          h(
            "div",
            { class: stateGroupClass(group) },
            group.title ? h("p", { class: "pg-state-title" }, h("bdi", {}, group.title)) : null,
            h("ul", { class: "pg-state-cells" }, ...group.cells.map(cellOf)),
          ),
        ),
      );
      links.refresh();
    },
    destroy() {
      links.clear();
      root.remove();
    },
  };
};

export default view;
