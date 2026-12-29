// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * A sound (docs/protocol.md §5.3, docs/plan.md D258): what is heard in words, a bar with Play, a slider and the
 * time (`sound-bar.ts`), and the texts of its cues. While it plays, or stands where the reader put it, the cues heard
 * there are marked: the text in the transcript, the range in the code. A press on a text goes to where it is said; one
 * in the code to where that is heard next.
 *
 * - The texts are no stops of the Tab key, since there may be hundreds: the slider is the way of the keyboard.
 * - Nothing scrolls by itself, neither the page nor the code: the reader may be reading elsewhere.
 * - A file that the page cannot play has no bar: its words stay.
 */
import { addDefaultSheet } from "../../core/styles.ts";
import type { Range, Sound } from "../../protocol/index.ts";
import { h, set, setText } from "../dom.ts";
import { restingOn } from "../linker.ts";
import { createLinks } from "./links.ts";
import type { TimedCue } from "./sound.ts";
import { createSoundBar } from "./sound-bar.ts";
import type { ItemViewFactory } from "./types.ts";
import css from "./view-sound.css?raw";

const view: ItemViewFactory = (host, _first, ctx) => {
  addDefaultSheet(css);
  let data: Sound | undefined;
  /** The words of each cue that has some. */
  let words = new Map<TimedCue, HTMLElement>();

  const alt = h("p", { class: "pg-sound-alt", part: "sound-alt", dir: "auto" });
  const text = h("p", { class: "pg-sound-text", part: "sound-text" });
  const box = h("div", { class: "pg-item pg-item-sound", part: "item-sound", role: "group" });
  host.replaceChildren(box);

  const bar = createSoundBar(ctx, () => {
    const now = new Set(bar.sound?.heard());
    for (const [cue, node] of words) set(node, "aria-current", now.has(cue) && "true");
  });
  const links = createLinks({
    get linker() {
      const linker = restingOn(ctx.linker, bar.ranges);
      // A press on the words goes there in the sound. The page does not leave the player for the code.
      return linker && { ...linker, show: (marks: readonly Range[]) => linker.show(marks) };
    },
  });

  function take(sound: Sound): void {
    links.clear();
    words = new Map();
    bar.take(sound);
    const { wav, cues = [], go } = bar.sound ?? {};
    // Its direction comes last: a browser looks for it in the whole text again at each piece that is added.
    text.removeAttribute("dir");
    text.replaceChildren();
    for (const timed of cues) {
      const { cue } = timed;
      // The spaces around the words are the transcript's: no line is drawn under them.
      const whole = cue.text ?? "";
      const said = whole.trim();
      const from = whole.length - whole.trimStart().length;
      text.append(whole.slice(0, from));
      if (said) {
        const node = h("span", { class: "pg-sound-cue", part: "sound-cue" }, said);
        if (wav) {
          node.addEventListener("click", () => go?.(cue.startMs));
          node.classList.add("pg-linkable");
        }
        links.add(node, cue.range, null);
        words.set(timed, node);
        text.append(node);
      }
      text.append(whole.slice(from + said.length));
    }
    set(box, "aria-label", sound.alt);
    setText(alt, sound.alt);
    box.replaceChildren(alt, ...(wav ? [bar.node] : []), ...(words.size > 0 ? [text] : []));
    text.dir = "auto";
  }

  return {
    update(item) {
      if (item.data !== data) {
        data = item.data as Sound;
        take(data);
      }
      set(box, "lang", item.lang);
      links.refresh();
      bar.update(item.lang);
    },
    destroy() {
      bar.destroy();
      box.remove();
    },
  };
};

export default view;
