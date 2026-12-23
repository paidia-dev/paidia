/**
 * The keys of a site's own texts, checked against the English catalogue (docs/plan.md D204): what a
 * page registers (`i18n.ts`) and what an element's `messages` holds.
 */
import { english, englishFor, isMetaKey, type Texts } from "../data/messages-base.ts";

/** The keys the console has named. */
const named = new Set<string>();

/**
 * Names in the console, once each, the keys that no playground says: misspelt, or renamed since.
 * No error, so that a page keeps working when it moves to a newer version.
 */
export function warnUnknownKeys(texts: Texts): void {
  for (const key of Object.keys(texts))
    if (!isMetaKey(key) && !named.has(key) && englishFor(english, key) === undefined) {
      named.add(key);
      console.warn(
        `paidia: messages: ${JSON.stringify(key)} is no message's key, so it is ignored`,
      );
    }
}
