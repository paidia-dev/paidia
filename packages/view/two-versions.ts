// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * Which of two versions of the code to keep (docs/plan.md D246): two buttons, right below the sentence that
 * `playground.ts` draws. The store holds a program that this page never showed, most often another tab's, and the
 * reader changed theirs. "Show the other" puts the other version in the editor and, pressed again, brings the first
 * one back; it says so as a pressed button. "Keep this one" keeps what the editor shows, and the focus goes to the
 * code, as the buttons go. No press takes away a version that the reader has not chosen against. A region (D140,
 * `regions.ts`): a page where this never happens does not load it.
 */
import { addDefaultSheet } from "../core/styles.ts";
import { buttonNames, h, set, setText } from "./dom.ts";
import type { RegionView, TwoVersions } from "./regions.ts";
import css from "./two-versions.css?raw";

export const view: RegionView<TwoVersions> = (host, ctx) => {
  addDefaultSheet(css);
  const keep = h("button", {
    type: "button",
    ...buttonNames("keep-version"),
    onclick: () =>
      void ctx.feature("storage").then((api) => {
        ctx.focusCode();
        return api.keepThis();
      }),
  });
  const show = h("button", {
    type: "button",
    ...buttonNames("show-version"),
    "aria-pressed": "false",
    onclick: (event: Event) =>
      void ctx
        .feature("storage")
        .then((api) => api.showOther({ by: event }))
        .then((shown) => {
          if (shown) set(show, "aria-pressed", String(show.ariaPressed !== "true"));
        }),
  });
  const group = h("div", { class: "pg-versions", part: "versions", role: "group" }, keep, show);
  return {
    update(value) {
      if (!value) {
        group.remove();
        // The next question is a new one.
        set(show, "aria-pressed", "false");
        return;
      }
      const t = ctx.translator;
      set(group, "aria-label", t("twoVersions"));
      setText(keep, t("keepThis"));
      setText(show, t("showOther"));
      keep.disabled = value.disabled;
      show.disabled = value.disabled;
      if (!group.parentNode) host.append(group);
    },
    destroy: () => group.remove(),
  };
};
