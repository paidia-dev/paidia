/**
 * The Wrap lines control (docs/plan.md D191): long lines of the code wrap, or scroll again, in every
 * playground of the page, and the choice is kept (`../preferences.ts`). It is not drawn on the `none`
 * and `plain` rungs, which always wrap (D170).
 */
import { prefer } from "../preferences.ts";
import type { Control } from "./control.ts";

export const wrap: Control = {
  name: "wrap",
  messages: ["wrapLines"],
  state: (s, t) =>
    s.editorRung === "none" || s.editorRung === "plain"
      ? { label: "", hidden: true }
      : { label: t("wrapLines"), pressed: s.wrap === true },
  press: (_pg, _event, s) => prefer({ wrap: s.wrap !== true }),
};
