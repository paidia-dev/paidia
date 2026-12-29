// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * Parts of an item that link to a range of the document (docs/plan.md D39, D52, D126): hovering
 * or focusing one marks its range in the editor, a click, Enter or Space scrolls it into view. The
 * range of the part with the focus stays marked when the pointer leaves: a press moves the page, and
 * the part from under the pointer.
 * `pg-linked` while the range is linked now (the pointer in the editor, a part hovered in any output),
 * `pg-marked` while the page marks it.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import type { Position, Range } from "../../protocol/index.ts";
import { type Linker, linkState, paintBand } from "../linker.ts";
import css from "./links.css?raw";
import type { ItemCtx } from "./types.ts";

export interface Links {
  /**
   * Links `element` to `range`, or to several: a press goes to the first. `control` is what takes the focus
   * and is a button to assistive technology: `element` itself, a part of it that holds no other control, or `null` for an
   * element that is a control already (`summary`).
   */
  add(
    element: Element,
    range: Range | readonly Range[] | undefined,
    control?: Element | null,
  ): void;
  /** Sets the classes of every linked element from what is linked and marked now. */
  refresh(): void;
  /** Forgets the elements (the view drew new ones). */
  clear(): void;
}

export function createLinks(
  ctx: Pick<ItemCtx, "linker">,
  /** Where the reader is in the document: under the pointer, unless a view says otherwise. */
  at?: (linker: Linker | undefined) => Position | undefined,
): Links {
  addDefaultSheet(css);
  let linked: { element: Element; ranges: readonly Range[]; takesFocus: Element }[] = [];
  const focused = () => linked.find((l) => l.takesFocus.matches(":focus"))?.ranges ?? [];
  return {
    add(element, range, control = element) {
      if (!ctx.linker || !range) return;
      const takesFocus = (control ?? element) as Element & HTMLOrSVGElement;
      const ranges = [range].flat();
      const show = (now: readonly Range[], scroll = false) => ctx.linker?.show(now, scroll);
      element.addEventListener("mouseenter", () => show(ranges));
      element.addEventListener("mouseleave", () => show(focused()));
      element.addEventListener("focusin", () => show(ranges));
      element.addEventListener("focusout", () => show([]));
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        // A press beside the control, on another cell of its row, focuses nothing by itself.
        takesFocus.focus({ preventScroll: true });
        show(ranges, true);
      });
      if (control) {
        control.setAttribute("tabindex", "0");
        control.setAttribute("role", "button");
        control.addEventListener("keydown", (event) => {
          const { key } = event as KeyboardEvent;
          if (key !== "Enter" && key !== " ") return;
          // Space would scroll the page.
          event.preventDefault();
          show(ranges, true);
        });
      }
      element.classList.add("pg-linkable");
      linked.push({ element, ranges, takesFocus });
    },
    refresh() {
      const now = linkState(ctx.linker, at);
      for (const { element, ranges } of linked) {
        element.classList.toggle("pg-linked", ranges.some(now.linked));
        element.classList.toggle("pg-marked", ranges.some(now.marked));
        paintBand(element, ctx.linker, ranges);
      }
    },
    clear() {
      linked = [];
    },
  };
}
