// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * Diagnostics, each linked to its range of the document (docs/plan.md D39, D126): its place, its
 * severity in the words that the editor's list of problems says (D169, D185), its message, and its
 * code. The first three are one button, beside the code, which may be a link.
 */
import type { Translator } from "../../core/i18n.ts";
import { addDefaultSheet } from "../../core/styles.ts";
import type { Diagnostic } from "../../protocol/index.ts";
import type { Linker } from "../linker.ts";
import { h } from "../dom.ts";
import { createLinks } from "./links.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-diagnostics.css?raw";

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;
const SAID = ["phraseError", "phraseWarning", "phraseInformation", "phraseHint"] as const;

const LINK = { load: () => import("../../core/code-link.ts").then((m) => m.linkCode) };

/** A diagnostic's code: its words, and a link where a page describes it, unless it may be foreign (D115). */
function codeOf({ code, codeDescription }: Diagnostic, foreign: () => boolean) {
  if (code === undefined || code === "") return undefined;
  const element = h("span", { class: "pg-diagnostic-code" }, String(code));
  if (codeDescription !== undefined && !foreign())
    void LINK.load()
      .then((link) => link(element, codeDescription, foreign))
      .catch((error: unknown) => console.error("a code is shown without its link:", error));
  return element;
}

/**
 * A place as the reader counts lines: from the first line they see (the prelude's, if it is
 * shown, D197), or "prelude" before it (D49).
 */
function place(at: { line: number; character: number }, linker: Linker | undefined, t: Translator) {
  const line = at.line + 1 - (linker?.numbered?.() ?? linker?.lineOffset?.() ?? 0);
  return line > 0 ? `${line}:${at.character + 1}` : t("prelude");
}

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  const links = createLinks(ctx);
  let shown: unknown;
  let key = "";
  const list = h("ul", { class: "pg-item pg-item-diagnostics", part: "item-diagnostics" });
  host.replaceChildren(list);
  return {
    update(item) {
      const t = ctx.translator();
      const lines = (item.data as Diagnostic[]).map((d) => place(d.range.start, ctx.linker, t));
      const now = `${!!ctx.linker}\0${ctx.foreign}\0${t.lang}\0${lines.join()}`;
      if (item.data !== shown || now !== key) {
        shown = item.data;
        key = now;
        links.clear();
        list.replaceChildren(
          ...(item.data as Diagnostic[]).map((d, i) => {
            const code = codeOf(d, () => ctx.foreign);
            const severity = d.severity ?? 1;
            const problem = h(
              "span",
              {},
              h("span", { class: "pg-place" }, lines[i]),
              " ",
              // The word alone: the message is the package's, a text of its own (D160).
              h(
                "span",
                { class: "pg-severity" },
                t(SAID[severity - 1] ?? SAID[0], { text: "" }).trim(),
              ),
              " ",
              h("span", { class: "pg-message" }, d.message),
            );
            const li = h(
              "li",
              { class: `pg-severity-${SEVERITY[severity]}` },
              problem,
              ...(code ? [" ", code] : []),
            );
            links.add(li, d.range, problem);
            return li;
          }),
        );
      }
      links.refresh();
    },
    destroy: () => list.remove(),
  };
};

export default view;
