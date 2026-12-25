// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is limited by a rate: the thread's time for one reader (./admission.ts), and a connection's
 * frames and output (./session.ts).
 */

/** Holds an amount that is taken from, and comes back with time. */
export interface Bucket {
  /** Whether some of it is left: what is taken is taken whole, so the last may overdraw it. */
  left(now?: number): boolean;
  /** Counts what was taken. */
  took(amount: number, now?: number): void;
}

/** A full bucket: `perSecond` come back each second, up to `most`. */
export function bucketOf(perSecond: number, most: number): Bucket {
  let left = most;
  let at = Date.now();
  const count = (now: number): number => {
    const back = (Math.max(0, now - at) * perSecond) / 1000;
    left = Math.min(most, left + back);
    at = now;
    return left;
  };
  return {
    left: (now = Date.now()) => count(now) > 0,
    took: (amount, now = Date.now()) => {
      left = count(now) - amount;
    },
  };
}
