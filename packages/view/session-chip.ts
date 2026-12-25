// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The session chip (docs/plan.md D98): at the end of the toolbar of a playground that names a
 * `session`, what the session has done ("Session nb · 3 runs"), this playground's own run in it
 * and whether its code changed since, and Reset session. When a timeout, a crash or a Stop ended the
 * environment it says why, with Run all again; a live region says it once. A region (D140,
 * `regions.ts`): a page without `session` downloads none of it. Its place is held from the first
 * paint by the base sheet's rule on the element's `session` attribute, so nothing moves when it
 * arrives with its look (`session-chip.css`). Its buttons press the controls `reset-session` and
 * `rerun-session` with the reader's event.
 */
import type { SessionState } from "../core/model/types.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { buttonNames, h, setText } from "./dom.ts";
import { giveFocus, leaveFocus } from "./focus.ts";
import type { RegionView } from "./regions.ts";
import css from "./session-chip.css?raw";

export const view: RegionView<SessionState> = (host, ctx) => {
  addDefaultSheet(css);
  const chip = h("span", { class: "pg-session", part: "session" });
  const label = h("span", { class: "pg-session-label", part: "session-label" });
  const cell = h("span", { class: "pg-session-cell", part: "session-cell" });
  const lost = h("span", { class: "pg-session-lost", part: "session-lost" });
  const said = h("span", { class: "pg-sr", role: "status" });
  const reset = h("button", {
    type: "button",
    ...buttonNames("session-reset"),
    onclick: (event: Event) => ctx.press("reset-session", event),
  });
  const rerun = h("button", {
    type: "button",
    ...buttonNames("session-rerun"),
    "data-pg-act": "run",
    onclick: (event: Event) => ctx.press("rerun-session", event),
  });
  host.append(chip);
  let shown: readonly Node[] = [];
  const show = (nodes: readonly Node[]) => {
    if (nodes.length === shown.length && nodes.every((n, i) => n === shown[i])) return;
    shown = nodes;
    chip.replaceChildren(...nodes, said);
  };
  // A press of one button may put the other in its place.
  leaveFocus(chip, () => giveFocus(chip.querySelector("button")));
  return {
    update(state) {
      const t = ctx.translator;
      if (!state) {
        show([]);
        return;
      }
      if (state.lost) {
        const words =
          state.lost.cause === "timeout" && state.lost.ms !== undefined
            ? t("sessionLostTimeout", { time: t.duration(state.lost.ms) })
            : t("sessionLostCrash");
        setText(lost, words);
        setText(said, words);
        setText(rerun, t("sessionRerun"));
        show([lost, rerun]);
        return;
      }
      said.replaceChildren();
      setText(label, t("sessionLabel", { name: state.name, count: state.runs }));
      setText(reset, t("sessionReset"));
      if (state.run === undefined) {
        show([label, reset]);
        return;
      }
      setText(cell, t(state.edited ? "sessionRunEdited" : "sessionRun", { n: state.run }));
      show([label, cell, reset]);
    },
    destroy: () => chip.remove(),
  };
};
