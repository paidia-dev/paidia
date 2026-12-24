// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The code a page fixes beside the reader's (docs/plan.md D197) as the view draws it: where there
 * is no CodeMirror (`none`, `plain`), and on the other rungs until the editor is there, which draws
 * the same lines itself. A labelled `<pre>` of the code's own class, so that it has the code's
 * font, padding and ground (D106), and its lines are `.pg-line` as the code's are. Never editable.
 */
import { codeRows } from "../core/code-rows.ts";
import type { MessageKey } from "../core/i18n.ts";
import type { FixedPart } from "../core/model/types.ts";
import { h, set } from "./dom.ts";

/** What a block is drawn for: the flags of the code beside it (`codeSlice`). */
export interface FixedFlags {
  readonly wrap: boolean;
  readonly numbered: boolean;
  readonly gutterless: boolean;
  readonly edited: boolean;
}

/** The words that name each block for a screen reader. */
const LABEL: Record<"prelude" | "after", MessageKey> = {
  prelude: "fixedBefore",
  after: "fixedAfter",
};

/** One block, before or after the code. */
export interface FixedBlock {
  readonly node: HTMLPreElement;
  /** Draws `part` as it is now, named in `words`. */
  draw(part: FixedPart, flags: FixedFlags, words: (key: MessageKey) => string): void;
}

export function fixedBlock(which: "prelude" | "after"): FixedBlock {
  const node = h("pre", {
    class: `pg-static pg-fixed pg-fixed-${which === "prelude" ? "before" : "after"}`,
    part: `fixed-${which === "prelude" ? "before" : "after"}`,
    role: "group",
  });
  let drawn: FixedPart | undefined;
  return {
    node,
    draw(part, flags, words) {
      set(node, "aria-label", words(LABEL[which]));
      // Code that scrolls is reached with the keyboard, as the code beside it is.
      set(node, "tabindex", flags.wrap ? undefined : 0);
      node.classList.toggle("pg-wraps", flags.wrap);
      node.classList.toggle("pg-numbered", flags.numbered);
      node.classList.toggle("pg-gutterless", flags.gutterless);
      node.classList.toggle("pg-edited", flags.edited);
      if (drawn === part) return;
      drawn = part;
      const { text, tokens } = part;
      const lines = codeRows(text, tokens, (piece, classes) =>
        classes ? h("span", { class: classes }, piece) : document.createTextNode(piece),
      );
      node.replaceChildren(
        ...lines.map((nodes) => h("span", { class: "pg-line" }, ...nodes, "\n")),
      );
    },
  };
}
