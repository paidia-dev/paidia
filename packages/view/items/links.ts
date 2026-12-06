// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Parts of an item that link to a range of the document (docs/plan.md D39, D52, D126): hovering
 * or focusing one marks its range in the editor, a click scrolls it into view. `pg-linked`
 * while the range is linked now (the pointer in the editor, a part hovered in any output),
 * `pg-marked` while the page marks it.
 */
import type { Range } from "../../protocol/index.ts";
import { linkState, showBand } from "../linker.ts";
import type { ItemCtx } from "./types.ts";

export interface Links {
  /** Links `element` to `range`: focusable (unless `focusable` is false), with the pointer's and focus's handlers. */
  add(element: Element, range: Range | undefined, options?: { focusable?: boolean }): void;
  /** Sets the classes of every linked element from what is linked and marked now. */
  refresh(): void;
  /** Forgets the elements (the view drew new ones). */
  clear(): void;
}

export function createLinks(ctx: ItemCtx): Links {
  let linked: { element: Element; range: Range }[] = [];
  return {
    add(element, range, options = {}) {
      if (!ctx.linker || !range) return;
      const show = (ranges: Range[], scroll = false) => ctx.linker?.show(ranges, scroll);
      if (options.focusable !== false) element.setAttribute("tabindex", "0");
      element.addEventListener("mouseenter", () => show([range]));
      element.addEventListener("mouseleave", () => show([]));
      element.addEventListener("focus", () => show([range]));
      element.addEventListener("blur", () => show([]));
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        show([range], true);
      });
      element.classList.add("pg-linkable");
      linked.push({ element, range });
    },
    refresh() {
      for (const { element, range } of linked) {
        const state = linkState(ctx.linker, range);
        element.classList.toggle("pg-linked", state.linked);
        element.classList.toggle("pg-marked", state.marked);
        showBand(element, ctx.linker?.band?.(range));
      }
    },
    clear() {
      linked = [];
    },
  };
}
