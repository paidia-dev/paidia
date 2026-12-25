// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Whether a program's error stream has said a problem's message already (docs/plan.md D169): a
 * diagnostic that it has said is not told twice.
 */

/**
 * How many characters all searches of one stream go over, the messages' own included. It is far more than
 * a compiler's warnings take. A message past it counts as not said.
 */
const SEARCHED = 100_000_000;
/** What a place that turns out to be inside another word costs, in characters gone over. */
const PLACE = 32;

const lineFeeds = (text: string) => text.replaceAll("\r\n", "\n");

/** Whether two characters stand in one word. */
const inWord = (a = "", b = "") => /^[\p{L}\p{N}_]{2}$/u.test(a + b);

/** Tells of a message whether `stream` has it, as words of its own and not as a part of others. */
export function saidIn(stream: string): (message: string) => boolean {
  const text = lineFeeds(stream);
  const known = new Map<string, boolean>();
  let left = SEARCHED;
  /** The end of the message found last: a stream mostly says its problems in their order. */
  let last = 0;

  /**
   * Whether `words` begin in `text` at `from` or after it, and before `to`. Knuth, Morris and Pratt's
   * search: it goes over each character once, where `indexOf` may compare a long message anew at every place.
   */
  const within = (words: string, from: number, to: number): boolean => {
    const { length } = words;
    const stop = Math.min(text.length, to + length - 1);
    if (stop - from < length || left < length) return false;
    left -= length;
    // For each beginning of the words, how much of its end is a beginning of them too.
    const back = new Int32Array(length);
    for (let i = 1, same = 0; i < length; i++) {
      const char = words.charCodeAt(i);
      while (same > 0 && words.charCodeAt(same) !== char) same = back[same - 1] as number;
      if (words.charCodeAt(same) === char) same++;
      back[i] = same;
    }
    for (let i = from, same = 0; i < stop && left > 0; i++, left--) {
      const char = text.charCodeAt(i);
      while (same > 0 && words.charCodeAt(same) !== char) same = back[same - 1] as number;
      if (words.charCodeAt(same) === char) same++;
      if (same < length) continue;
      const end = i + 1;
      const at = end - length;
      if (!inWord(text[at - 1], text[at]) && !inWord(text[end - 1], text[end])) {
        last = end;
        return true;
      }
      left -= PLACE;
      same = back[length - 1] as number;
    }
    return false;
  };

  return (message) => {
    const words = lineFeeds(message).trim();
    if (words === "") return false;
    let said = known.get(words);
    if (said === undefined) {
      const from = last;
      said = within(words, from, text.length) || within(words, 0, from);
      known.set(words, said);
    }
    return said;
  };
}
