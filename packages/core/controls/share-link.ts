/**
 * The Share control (docs/plan.md D191): the reader's press makes the link that carries the code
 * (`feature("share").shareLink()`). Where a finger is the pointer and the browser has the system's
 * share sheet, it opens that; elsewhere, or where the sheet cannot open, the link goes to the
 * clipboard and the button says "Link copied" for `ACKNOWLEDGED_MS`. A link longer than `MAX_LINK`
 * is not given: mail and chat programs cut it, and what is left opens as nothing. It is not drawn
 * for a playground without `share`.
 */
import { isReaderPress } from "../../kernel/index.ts";
import type { Control } from "./control.ts";

/** The longest link that the control gives, in characters: about 20 kB of code. */
export const MAX_LINK = 8000;

class TooLong extends Error {}

export const share: Control = {
  name: "share",
  messages: ["share", "linkCopied", "linkTooLong"],
  says: ["linkCopied", "linkTooLong"],
  state: (s, t) =>
    s.share ? { label: t(s.acknowledged ?? "share") } : { label: "", hidden: true },
  async press(pg, event, s) {
    // Only a press of the reader's: the clipboard and the sheet refuse a call with no gesture anyway.
    if (!s.share || !isReaderPress(event)) return;
    const link = (async () => {
      const url = await (await pg.feature("share")).shareLink();
      if (url.length > MAX_LINK) throw new TooLong();
      return url;
    })();
    try {
      if ("share" in navigator && matchMedia("(pointer: coarse)").matches) {
        const url = await link;
        try {
          await navigator.share({ title: s.title || document.title, url });
          return;
        } catch (error) {
          // The reader closed the sheet.
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      // Asked for in the turn of the press, with the link to come: Safari refuses a later call.
      const text = link.then((url) => new Blob([url], { type: "text/plain" }));
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      return { said: "linkCopied" };
    } catch (error) {
      // The clipboard's own error may stand for the link's.
      const long = await link.then(
        () => false,
        (why) => why instanceof TooLong || why instanceof RangeError,
      );
      if (long) return { said: "linkTooLong" };
      throw error;
    }
  },
};
