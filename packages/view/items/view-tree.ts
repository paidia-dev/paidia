// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A tree; a node with a `range` links to that part of the document (docs/plan.md D39, D126). One of more than
 * `TREE_LEVELS` levels is drawn so far, and a line below it says so (D244).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { classToken } from "../../data/items-html.ts";
import { TREE_LEVELS } from "../../data/tree-levels.ts";
import type { Tree } from "../../protocol/index.ts";
import { h, set, setText } from "../dom.ts";
import { createLinks, type Links } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-tree.css?raw";

/** A worker's `kind` as at most one class token (D105): the item's data never adds a class. */
export function kindClass(kind: string | undefined): string | undefined {
  const token = kind ? classToken(kind) : "";
  return token ? `pg-kind-${token}` : undefined;
}

/** A node, at a level from 1; `cut` is told of each whose children are too deep to draw. */
export function node(tree: Tree, links: Links, cut: () => void, level = 1): HTMLElement {
  const li = h("li", { class: kindClass(tree.kind) });
  const more = !!tree.children?.length;
  if (tree.children && more && level < TREE_LEVELS) {
    const summary = h("summary", {}, h("bdi", {}, tree.label));
    links.add(summary, tree.range, null);
    li.append(
      h(
        "details",
        { open: true },
        summary,
        h("ul", {}, ...tree.children.map((child) => node(child, links, cut, level + 1))),
      ),
    );
  } else {
    const leaf = h("bdi", { class: "pg-tree-leaf" }, tree.label);
    links.add(leaf, tree.range);
    li.append(leaf);
    if (more) {
      li.append(" …");
      cut();
    }
  }
  return li;
}

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  let shown: unknown;
  let linked = false;
  const list = h("ul", { class: "pg-item pg-item-tree", part: "item-tree" });
  const note = h("p", { class: "pg-note-line" });
  host.replaceChildren(list);
  return {
    update(item) {
      set(list, "lang", item.lang);
      if (item.data !== shown || linked !== !!ctx.linker) {
        shown = item.data;
        linked = !!ctx.linker;
        links.clear();
        let cut = false;
        list.replaceChildren(
          node(item.data as Tree, links, () => {
            cut = true;
          }),
        );
        if (cut) list.after(note);
        else note.remove();
      }
      setText(note, ctx.translator()("treeShown", { count: TREE_LEVELS }));
      links.refresh();
    },
    destroy: () => host.replaceChildren(),
  };
};

export default view;
