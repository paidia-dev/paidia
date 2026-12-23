/**
 * The tag that a built directory lists a file of texts under, so that a page finds it
 * (docs/plan.md D204, D205). A page takes the first file that `localeChain` gives for its language, and that
 * file holds all that the directory has for it. For a page in `zh-TW` the chain is `zh-Hant-TW`,
 * `zh-Hant`, `zh-TW`: beside a file for `zh-Hant` one for `zh-TW` would never be read. It is listed as
 * `zh-Hant-TW`.
 */
import { localeChain, localeKey } from "../data/locale-chain.ts";

/** Where the file for `given` goes. */
export interface ListedTag {
  readonly given: string;
  /** The tag a page looks for (`nb` for `no`); undefined where none looks for `given`. */
  readonly tag: string | undefined;
}

/** One for each file to write, by the first of `tags` that asks for it. */
export function listedTags(tags: readonly string[]): ListedTag[] {
  const keys = new Set(tags.map(localeKey));
  const listed = new Map<string, ListedTag>();
  for (const given of tags) {
    const chain = localeChain(given);
    const at = chain.findIndex((tag) => localeKey(tag) === localeKey(given));
    const before = chain.slice(0, Math.max(at, 0)).some((tag) => keys.has(localeKey(tag)));
    const tag = before ? chain[0] : chain[at];
    const key = localeKey(tag ?? given);
    if (!listed.has(key)) listed.set(key, { given, tag });
  }
  return [...listed.values()];
}
