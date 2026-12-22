/**
 * The foreign texts that a playground had, or an element over the playgrounds it makes
 * (docs/plan.md D115): one that comes back, with nobody saying whose it is, stays foreign. A net,
 * not a proof: whole texts alone, as they were given and as they were when other text replaced them.
 */
import { documentHash } from "../data/prefix.ts";

/** How many are remembered: the oldest is forgotten first. */
const MAX = 256;

export class ForeignTexts {
  /** The texts' hashes, the oldest first: a set keeps the order its values came in. */
  readonly #hashes = new Set<string>();

  has(text: string): boolean {
    return this.#hashes.size > 0 && this.#hashes.has(documentHash(text));
  }

  /** `text` is the newest now. An empty text is nobody's, and not kept. */
  add(text: string): void {
    if (!text) return;
    const hash = documentHash(text);
    this.#hashes.delete(hash);
    this.#hashes.add(hash);
    if (this.#hashes.size > MAX) this.#hashes.delete(this.#hashes.values().next().value as string);
  }

  /** `text` is said to be the site's or the reader's. */
  delete(text: string): void {
    this.#hashes.delete(documentHash(text));
  }
}
