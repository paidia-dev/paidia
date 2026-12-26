// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is limited by a rate: the thread's time for one reader (./admission.ts), and a connection's
 * frames and output (./session.ts). And the clock for the first of them.
 */
import { openSync, readSync } from "node:fs";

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

/** Linux's account of this thread: the time it ran, the time it waited for a processor, both in ns. */
let account: number | undefined | null;
const line = Buffer.alloc(96);

/** How long this thread has waited for a processor that others had, in ms; 0 where nothing says it. */
function waited(): number {
  if (account === null) return 0;
  try {
    account ??= openSync("/proc/thread-self/schedstat", "r");
    const size = readSync(account, line, 0, line.length, 0);
    return Number(line.toString("latin1", 0, size).split(" ")[1]) / 1e6;
  } catch {
    account = null;
    return 0;
  }
}

/**
 * A clock in ms that stands still while this thread waits for a processor: between two readings
 * is what the thread worked, also on a machine whose jails take every processor (D221). Not
 * `process.threadCpuUsage()`: Linux brings that number up to date at its ticks, and a piece of work
 * that is shorter than one mostly counts nothing.
 */
export const threadTime = (): number => performance.now() - waited();
