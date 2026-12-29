// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The state of a program as memory cells (docs/plan.md D271), for a part of an output with the view `cells`. What is
 * drawn is decided by `drawCells` (`data/state-cells.ts`), which the static page has too; here it becomes nodes. A cell
 * with a range links to that part of the document, as in the list (`view-state.ts`): the whole cell to the pointer, its
 * box to the keyboard.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { drawCells, type DrawnCell } from "../../data/state-cells.ts";
import type { State } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import { createLinks } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-cells.css?raw";

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  const root = h("div", { class: "pg-item pg-item-cells", part: "item-state" });
  host.replaceChildren(root);
  let shown: unknown;
  let words: unknown;
  let lang: string | undefined;
  let linked = false;

  /** The box or the row that takes the focus of the cell being made. */
  let control: Element | undefined;
  const nodeOf = (drawn: DrawnCell): HTMLElement => {
    const { tag, look, isSilent, isItems, cell, isControl, children } = drawn;
    const node = h(
      tag,
      {
        class: look || null,
        part: cell && "state-cell",
        lang: isItems && lang,
        "aria-hidden": isSilent && "true",
      },
      ...children.map((child) => (typeof child === "string" ? child : nodeOf(child))),
    );
    if (isControl) control = node;
    if (cell) links.add(node, cell.range, control);
    return node;
  };

  return {
    update(item) {
      const t = ctx.translator();
      if (item.data === shown && words === t && linked === !!ctx.linker) return links.refresh();
      shown = item.data;
      words = t;
      lang = item.lang;
      linked = !!ctx.linker;
      links.clear();
      root.replaceChildren(
        nodeOf(drawCells(item.data as State, (count) => t("stateUnused", { count }))),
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
