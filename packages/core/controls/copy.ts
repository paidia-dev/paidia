/**
 * The Copy control (docs/plan.md D91): the reader's press puts the code, or with `output` that
 * output's text, on the clipboard. It loads when a toolbar, a `<paidia-control name="copy">` or
 * a `commandfor` button with `--copy` first needs it; a page that names none pays for the name.
 */
import { itemsToText } from "../../protocol/index.ts";
import type { Control, ControlSnapshot } from "./control.ts";
import { isPress } from "./press.ts";

/** The text of the output a control stands for, if it has any. */
const outputText = (s: ControlSnapshot): string =>
  s.output === undefined ? "" : itemsToText(s.outputs[s.output]?.items ?? []);

export const copy: Control = {
  name: "copy",
  messages: ["copy", "copyOutput"],
  state(s, t) {
    if (s.output === undefined) return { label: t("copy") };
    return { label: t("copyOutput"), disabled: outputText(s) === "" };
  },
  async press(pg, event, s) {
    // Only a press of the reader's copies; the clipboard refuses a call with no gesture anyway.
    if (!isPress(event)) return;
    const text = s.output === undefined ? pg.code : outputText(s);
    if (text !== "") await navigator.clipboard.writeText(text);
  },
};
