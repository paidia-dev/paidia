// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * Test verdicts (docs/protocol.md §5.3, docs/plan.md D126): a mark, the name, the message, the values
 * compared. Above three or more stands how many passed: of fewer the eye sees it.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import type { KindData } from "../../protocol/index.ts";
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
      const key = `${t.lang}\0${t("passed")}\0${t("failed")}\0${t("expected")}\0${t("got")}\0${t("srTests")}`;
      if (item.data === shown && key === words) return;
      shown = item.data;
      words = key;
      const value = (word: string, text: string | undefined) =>
        text === undefined ? [] : [h("dt", {}, word), h("dd", {}, text)];
      const verdicts = item.data as KindData<"application/vnd.playground.verdicts+json">;
      if (verdicts.length < COUNTED) count.remove();
      else {
        const passed = verdicts.filter((v) => v.ok).length;
        setText(count, t("srTests", { passed, total: verdicts.length }));
        list.before(count);
      }
      list.replaceChildren(
        ...verdicts.map((v) =>
          h(
            "li",
            { class: v.ok ? "pg-ok" : "pg-fail" },
            h("span", { class: "pg-verdict", "aria-hidden": "true" }, v.ok ? "✓" : "✗"),
            h("span", { class: "pg-sr" }, v.ok ? t("passed") : t("failed")),
            ` ${v.name}`,
            v.message ? h("pre", { class: "pg-verdict-message" }, h("bdi", {}, v.message)) : null,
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
