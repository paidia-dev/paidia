// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A formula item (docs/protocol.md §5.3, docs/plan.md D194): MathML, which the browser lays out. The
 * elements are made one by one from the tree that `data/formula.ts` reads from the text, so nothing the
 * program sent is parsed as markup by the page. Its words name it to a screen reader, and stand in its
 * place where it is refused. While it is wider than its place and scrolls it is a tab stop, so that the
 * arrow keys scroll it (D185).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import { type FormulaNode, planFormulas } from "../../data/formula.ts";
import { oneLine } from "../../data/one-line.ts";
import type { KindData } from "../../protocol/index.ts";
import { h, set } from "../dom.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-formula.css?raw";

const MATHML = "http://www.w3.org/1998/Math/MathML";

function draw({ name, attributes, children }: FormulaNode): Element {
  const element = document.createElementNS(MATHML, name);
  for (const [key, value] of attributes) element.setAttribute(key, value);
  element.append(...children.map((child) => (typeof child === "string" ? child : draw(child))));
  return element;
}

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  let shown: unknown;
  let tree: FormulaNode | string | undefined;
  let words = "";
  const box = h("div", { class: "pg-item pg-item-formula", part: "item-formula" });
  host.replaceChildren(box);
  const observer = new ResizeObserver(() => {
    const scrolls = box.scrollWidth > box.clientWidth;
    set(box, "tabindex", scrolls && 0);
    set(box, "role", scrolls && "group");
    set(box, "aria-label", scrolls && words);
  });
  return {
    update(item) {
      set(box, "lang", item.lang);
      const now = planFormulas(ctx.items).get(item);
      if (item.data === shown && now === tree) return;
      shown = item.data;
      tree = now;
      const { alt } = item.data as KindData<"application/mathml+xml">;
      words = oneLine(alt);
      box.replaceChildren(typeof tree === "object" ? draw(tree) : alt);
      const math = box.querySelector("math");
      if (math) set(math, "aria-label", words);
      // Observed anew, it is measured when it is next laid out, though its box stays as it was.
      observer.disconnect();
      observer.observe(box);
    },
    destroy() {
      observer.disconnect();
      box.remove();
    },
  };
};

export default view;
