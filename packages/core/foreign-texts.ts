/**
 * The foreign texts of this page (docs/plan.md D115), one set for all its playgrounds: one that
 * the site sets again, with nobody saying whose it is, stays foreign. A net, not a proof: whole
 * texts alone, as they were given, as they were when other text replaced them, as the latest
 * changes left them (a page that writes back what it hears is often a few keys behind), and what
 * the playgrounds hold now.
 *
 * The texts are kept, not their short hashes: a stranger can make a text with the hash of the
 * page's own, which Reset would then forget. Two texts are the same if all but their blanks is: an
 * element reads its children without their common indentation, and a page may tidy what it writes
 * back (`trim()`, the blanks at the lines' ends). The stranger chooses the text, so any blank counts.
 * A text that is given back, or that an editor brings back, is another one if it differs in more than
 * `dedent()` takes away: blanks are part of a program (Python's blocks).
 */

import { dedent } from "./dedent.ts";

/** `text` without its blanks. */
const gist = (text: string): string => text.replace(/\s+/g, "");

const BLANK = /\s/;

/** Whether `text` without its blanks is `of`, which `gist()` gave. It makes no copy of a long text. */
function isGist(text: string, of: string): boolean {
  if (text.length < of.length) return false;
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit === of.charCodeAt(at)) at++;
    else if (unit !== 32 && unit !== 10 && !BLANK.test(text.charAt(i))) return false;
  }
  return at === of.length;
}

/** How many are kept, and how many characters in all: the oldest go first, the newest always stays. */
const MAX = 256;
const MAX_LENGTH = 2 ** 24;

/** How many of the latest steps are kept, and how many characters of them: apart, so that typing drives no text out. */
const MAX_STEPS = 64;
const MAX_STEPS_LENGTH = 2 ** 22;
/** So many are kept whatever their length, which a stranger chooses: as many as an element's window of echoes. */
const MIN_STEPS = 32;

/** Each text by its `dedent()`, the oldest first: its gist, and the writer whose last change made it, if one did. */
const texts = new Map<string, { readonly gist: string; readonly by: object | undefined }>();
let length = 0;

/** What the latest changes made of foreign programs, the oldest first: as it was, since each key adds one. */
const steps: string[] = [];
let stepsLength = 0;

/** The documents that are foreign now: their code counts, however much other playgrounds took in since. */
const holders = new Set<Holder>();

/** What holds a foreign program. */
interface Holder {
  readonly code: string;
}

const forget = (whole: string): void => {
  if (texts.delete(whole)) length -= whole.length;
};

/** Whether a kept text is `whole`, whose gist is `text`: the cheap question first. */
const isWhole = (kept: string, whole: string, text: string): boolean =>
  isGist(kept, text) && dedent(kept) === whole;

export const foreignTexts = {
  /** Whether `given`, which a page writes, is one of them, whatever its blanks. */
  has(given: string): boolean {
    if (texts.size === 0 && steps.length === 0 && holders.size === 0) return false;
    const text = gist(given);
    if (!text) return false;
    for (const kept of texts.values()) if (kept.gist === text) return true;
    if (steps.some((step) => isGist(step, text))) return true;
    for (const { code } of holders) if (isGist(code, text)) return true;
    return false;
  },

  /**
   * Whether `given`, which an editor brings back (an undo), is one of them. It comes back as it was,
   * and the reader's new line in the page's own text makes no stranger's of it.
   */
  hasWhole(given: string): boolean {
    // The step just recorded, most often: found at once in a long program too.
    if (steps.includes(given)) return true;
    const text = gist(given);
    if (!text) return false;
    const whole = dedent(given);
    if (texts.has(whole) || steps.some((step) => isWhole(step, whole, text))) return true;
    for (const { code } of holders) if (isWhole(code, whole, text)) return true;
    return false;
  },

  /** Whether `holder`'s code is foreign, from now on. */
  hold(holder: Holder, foreign: boolean): void {
    if (foreign) holders.add(holder);
    else holders.delete(holder);
  },

  /**
   * `given` is the newest now. An empty text is nobody's, and not kept. `writer`: the text is what
   * their last change made. It takes the place of the one before, so that somebody who types drives
   * no other text out.
   */
  add(given: string, writer?: object): void {
    const text = gist(given);
    if (!text) return;
    if (writer)
      for (const [kept, { by }] of texts)
        if (by === writer) {
          forget(kept);
          this.step(kept);
        }
    // One that was given, or replaced, stays when the writer goes on.
    const whole = dedent(given);
    const kept = texts.get(whole);
    forget(whole);
    texts.set(whole, { gist: text, by: kept && !kept.by ? undefined : writer });
    length += whole.length;
    for (const [oldest] of texts) {
      if (oldest === whole || (texts.size <= MAX && length <= MAX_LENGTH)) break;
      forget(oldest);
    }
  },

  /** `text` is what a change just made of a foreign program: the reader typed in it, say. */
  step(text: string): void {
    steps.push(text);
    stepsLength += text.length;
    while (steps.length > MAX_STEPS || (steps.length > MIN_STEPS && stepsLength > MAX_STEPS_LENGTH))
      stepsLength -= (steps.shift() as string).length;
  },

  /** `given` is said to be the site's or the reader's: it alone, not one that differs from it in blanks. */
  delete(given: string): void {
    const text = gist(given);
    const whole = dedent(given);
    forget(whole);
    for (let at = steps.length - 1; at >= 0; at--)
      if (isWhole(steps[at] as string, whole, text))
        stepsLength -= (steps.splice(at, 1)[0] as string).length;
  },

  /** Forgets every text (for tests). */
  clear(): void {
    texts.clear();
    length = 0;
    steps.length = 0;
    stepsLength = 0;
    holders.clear();
  },
};
