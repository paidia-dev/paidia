/**
 * The Copy control (docs/plan.md D91, D143): the reader's press puts the code on the clipboard,
 * or, for a control that stands for an output (`<paidia-control name="copy" output="…">`), the
 * output's text: `itemsToText`, where an HTML, Markdown, image or site kind gives nothing, with
 * no terminal control left in it (`clean`). It is disabled while that output has no text. A press that copied says "Copied" (`copied`) for
 * `ACKNOWLEDGED_MS`, in the button and once in the playground's live region. It loads when a
 * toolbar, a `<paidia-control name="copy">` or a `commandfor` button with `--copy` first needs it;
 * a page that names none pays for the name only.
 */
import { itemsToText } from "../../protocol/items-text.ts";
import type { Control, ControlSnapshot } from "./control.ts";
import { isPress } from "./press.ts";

/** Whether a character is kept: no C0 control but tab and line break, no DEL, no C1 control. */
const kept = (c: string) => {
  const n = c.charCodeAt(0);
  return n === 0x09 || n === 0x0a || (n > 0x1f && n < 0x7f) || n > 0x9f;
};

/**
 * The text as the view shows it, safe to paste into a terminal: CR and CRLF become a line break,
 * and the controls go. Bidi and zero-width characters stay.
 */
const clean = (text: string) => [...text.replace(/\r\n?/g, "\n")].filter(kept).join("");

/** The text of the output the control stands for; undefined when it stands for the playground. */
const outputText = (s: ControlSnapshot): string | undefined =>
  s.output === undefined ? undefined : clean(itemsToText(s.outputs[s.output]?.items ?? []));

export const copy: Control = {
  name: "copy",
  messages: ["copy", "copyOutput", "copied"],
  says: ["copied"],
  state(s, t) {
    const text = outputText(s);
    const label = t(s.acknowledged ?? (s.output === undefined ? "copy" : "copyOutput"));
    return text === "" ? { label, disabled: true } : { label };
  },
  async press(pg, event, s) {
    // Only a press of the reader's copies; the clipboard refuses a call with no gesture anyway.
    const text = outputText(s) ?? pg.code;
    if (!isPress(event) || text === "") return;
    // Plain text only: the clipboard gets no `text/html`, whatever the items were.
    await navigator.clipboard.writeText(text);
    return { said: "copied" };
  },
};
