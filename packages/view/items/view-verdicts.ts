// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * Test verdicts (docs/protocol.md §5.3, docs/plan.md D126): a mark, the name, the message, the values
 * compared. Above three or more stands how many passed: of fewer the eye sees it. A skipped test says so
 * in a word for every reader, since its mark is not known as the others' are (D237).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import type { KindData } from "../../protocol/index.ts";
import { tallyOf } from "../../protocol/outputs.ts";
import { h, setText } from "../dom.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-verdicts.css?raw";

/** From how many tests on their count is said. */
const COUNTED = 3;

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  let shown: unknown;
  let words = "";
  const list = h("ul", { class: "pg-item pg-item-verdicts", part: "item-verdicts" });
  // Not for a live region to say: the playground's says it already (D193).
  const count = h("p", { class: "pg-note-line", part: "verdicts-count", "aria-live": "off" });
  host.replaceChildren(list);
  return {
    update(item) {
      const t = ctx.translator();
      const key = `${t.lang}\0${t("passed")}\0${t("failed")}\0${t("skipped")}\0${t("expected")}\0${t("got")}\0${t("srTests")}`;
      if (item.data === shown && key === words) return;
      shown = item.data;
      words = key;
      const value = (word: string, text: string | undefined) =>
        text === undefined ? [] : [h("dt", {}, word), h("dd", { lang }, text)];
      const { lang } = item;
      const verdicts = item.data as KindData<"application/vnd.playground.verdicts+json">;
      const tally = tallyOf(verdicts);
      if (tally.total < COUNTED) count.remove();
      else {
        setText(count, t("srTests", tally));
        list.before(count);
      }
      const why = (text: string | undefined) =>
        text ? h("pre", { class: "pg-verdict-message" }, h("bdi", { lang }, text)) : null;
      list.replaceChildren(
        ...verdicts.map((v) =>
          h(
            "li",
            { class: v.skipped !== undefined ? "pg-skip" : v.ok ? "pg-ok" : "pg-fail" },
            h(
              "span",
              { class: "pg-verdict", "aria-hidden": "true" },
              v.skipped !== undefined ? "–" : v.ok ? "✓" : "✗",
            ),
            // As far from the mark as the others' names: their words are out of the line.
            v.skipped !== undefined ? " " : null,
            v.skipped !== undefined
              ? h("span", {}, t("skipped"))
              : h("span", { class: "pg-sr" }, v.ok ? t("passed") : t("failed")),
            ...(lang ? [" ", h("span", { lang }, v.name)] : [` ${v.name}`]),
            why(v.skipped),
            why(v.message),
            v.expected === undefined && v.got === undefined
              ? null
              : h(
                  "dl",
                  { class: "pg-verdict-values" },
                  ...value(t("expected"), v.expected),
                  ...value(t("got"), v.got),
                ),
          ),
        ),
      );
    },
    destroy: () => host.replaceChildren(),
  };
};

export default view;
