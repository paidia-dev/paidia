// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A clock that goes evenly, made of one that goes in steps (docs/plan.md D269). The clock of an `AudioContext` moves
 * on by a block of samples at once, some 3 to 50 ms, so a line drawn by it hops. The page's own goes evenly, but
 * is not the device's: this one goes by the page's, and leans to what the other says.
 */

/** Within what time it has leant to the other clock, in milliseconds: slowly enough that nobody sees it. */
const LEANS_IN = 1000;

/** How far it may be from the other clock at most, in milliseconds: where that one stands, this one does so too. */
const WITHIN = 100;

/** Milliseconds, as `says` gives them, but evenly. It begins with what `says` gives at its first call. */
export function evenClock(says: () => number): () => number {
  let [last, ahead] = [0, Number.NaN];
  return () => {
    const now = performance.now();
    const to = says() - now;
    if (Number.isNaN(ahead)) ahead = to;
    ahead += (to - ahead) * Math.min(1, (now - last) / LEANS_IN);
    ahead = Math.min(to + WITHIN, Math.max(to - WITHIN, ahead));
    last = now;
    return now + ahead;
  };
}
