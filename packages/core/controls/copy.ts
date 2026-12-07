/**
 * The Copy control (docs/plan.md D91): the reader's press puts the code on the clipboard. It
 * loads when a toolbar, a `<paidia-control name="copy">` or a `commandfor` button with `--copy`
 * first needs it; a page that names none pays for the name only.
 */
import type { Control } from "./control.ts";
import { isPress } from "./press.ts";

export const copy: Control = {
  name: "copy",
  messages: ["copy"],
  state(_s, t) {
    return { label: t("copy") };
  },
  async press(pg, event) {
    // Only a press of the reader's copies; the clipboard refuses a call with no gesture anyway.
    if (isPress(event) && pg.code !== "") await navigator.clipboard.writeText(pg.code);
  },
};

export const controls = { copy };
