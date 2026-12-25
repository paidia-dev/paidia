// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The hidden code before the reader's on `editor="plain"` and `"none"` (docs/plan.md D49, D242): a region
 * above the code (D140, `regions.ts`); CodeMirror folds the same text behind the same line inside the
 * editor. The line is a disclosure (`aria-expanded`, `aria-controls`) and says how many lines there
 * are, and with a setup that they run first; a press shows them below it, read only. Its place is the base
 * sheet's, which holds it from the first paint (`data-held`); its look is in `hidden-region.css`.
 */
import { codeText } from "../core/code-text.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { buttonNames, h, set, setText } from "./dom.ts";
import css from "./hidden-region.css?raw";
import type { HiddenCode, RegionView } from "./regions.ts";

let nextId = 0;

export const view: RegionView<HiddenCode> = (host, ctx) => {
  addDefaultSheet(css);
  const id = `pg-hidden${++nextId}`;
  let open = false;
  let drawn: string | undefined;
  const toggle = h("button", {
    type: "button",
    ...buttonNames("prelude-toggle"),
    id: `${id}-toggle`,
    "aria-controls": id,
    onclick: () => {
      open = !open;
      draw();
    },
  });
  const text = h("pre", {
    class: "pg-hidden-text",
    part: "prelude-text",
    id,
    role: "group",
    "aria-labelledby": `${id}-toggle`,
  });
  const nodes = [h("div", { class: "pg-hidden-bar" }, toggle), text];
  host.append(...nodes);
  let value: HiddenCode | undefined;

  const draw = () => {
    if (!value) return;
    const count = value.text.split("\n").length;
    const words = ctx.translator(value.setup ? "setupToggle" : "preludeToggle", { count });
    setText(toggle, `${open ? "▾" : "▸"} ${words}`);
    set(toggle, "aria-expanded", String(open));
    set(text, "hidden", !open);
    if (drawn === value.text) return;
    drawn = value.text;
    text.replaceChildren(...codeText(drawn));
  };
  return {
    update(given) {
      value = given;
      draw();
    },
    destroy() {
      for (const node of nodes) node.remove();
    },
  };
};
