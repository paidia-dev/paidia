// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/** A tree; a node with a `range` links to that part of the document (docs/plan.md D39, D126). */
import { addDefaultSheet } from "../../core/styles.ts";
import { classToken } from "../../data/items-html.ts";
import type { Tree } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import { createLinks, type Links } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-tree.css?raw";

/** A worker's `kind` as at most one class token (D105): the item's data never adds a class. */
export function kindClass(kind: string | undefined): string | undefined {
  const token = kind ? classToken(kind) : "";
  return token ? `pg-kind-${token}` : undefined;
}

export function node(tree: Tree, links: Links): HTMLElement {
  const li = h("li", { class: kindClass(tree.kind) });
  if (tree.children?.length) {
    const summary = h("summary", {}, tree.label);
    links.add(summary, tree.range, { focusable: false });
    li.append(
      h(
        "details",
        { open: true },
        summary,
        h("ul", {}, ...tree.children.map((child) => node(child, links))),
      ),
    );
  } else {
    const leaf = h("span", { class: "pg-tree-leaf" }, tree.label);
    links.add(leaf, tree.range);
    li.append(leaf);
  }
  return li;
}

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  let shown: unknown;
  let linked = false;
  const list = h("ul", { class: "pg-item pg-item-tree", part: "item-tree" });
  host.replaceChildren(list);
  return {
    update(item) {
      if (item.data !== shown || linked !== !!ctx.linker) {
        shown = item.data;
        linked = !!ctx.linker;
        links.clear();
        list.replaceChildren(node(item.data as Tree, links));
      }
      links.refresh();
    },
    destroy: () => list.remove(),
  };
};

export default view;
