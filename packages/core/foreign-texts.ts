/**
 * The foreign texts of this page (docs/plan.md D115), one set for all its playgrounds: one that
 * the site sets again, with nobody saying whose it is, stays foreign. A net, not a proof: whole
 * texts alone, as they were given and as they were when other text replaced them.
 *
 * The texts are kept, not their short hashes: a stranger can make a text with the hash of the
 * page's own, which Reset would then forget. They are compared by `dedent()`, so that a text read
 * from `value` and written back as an element's children is the same text.
 */
import { dedent } from "./dedent.ts";

/** How many are kept, and how many characters in all: the oldest go first, the newest always stays. */
const MAX = 256;
const MAX_LENGTH = 2 ** 24;

/** Each text, the oldest first; with the writer whose last change made it, if one did. */
const texts = new Map<string, object | undefined>();
let length = 0;

const forget = (text: string): void => {
  if (texts.delete(text)) length -= text.length;
};

export const foreignTexts = {
  has: (text: string): boolean => texts.size > 0 && texts.has(dedent(text)),

  /**
   * `given` is the newest now. An empty text is nobody's, and not kept. `writer`: the text is what
   * their last change made. It takes the place of the one before, so that somebody who types drives
   * no other text out.
   */
  add(given: string, writer?: object): void {
    const text = dedent(given);
    if (!text) return;
    if (writer) for (const [kept, by] of texts) if (by === writer) forget(kept);
    // One that was given, or replaced, stays when the writer goes on.
    const by = texts.has(text) && !texts.get(text) ? undefined : writer;
    forget(text);
    texts.set(text, by);
    length += text.length;
    for (const [oldest] of texts) {
      if (oldest === text || (texts.size <= MAX && length <= MAX_LENGTH)) break;
      forget(oldest);
    }
  },

  /** `text` is said to be the site's or the reader's. */
  delete(text: string): void {
    forget(dedent(text));
  },

  /** Forgets every text (for tests). */
  clear(): void {
    texts.clear();
    length = 0;
  },
};
