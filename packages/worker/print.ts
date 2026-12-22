// SPDX-License-Identifier: MIT OR Apache-2.0
/** What a program prints, sent as it comes while it prints little, gathered once it prints much. */
import type { Item } from "../protocol/public.ts";

export type Stream = "stdout" | "stderr";

/**
 * A run sends its first writes at once, so that a program that prints a few lines and then never
 * yields has shown them all. Past `QUICK_WRITES` it sends at most one message each `HOLD_MS`, which
 * a reader sees as at once: the host takes 1000 messages a second and 20,000 items a run
 * (docs/protocol.md §4.5), and a program can write a line in a microsecond. Each `HOLD_MS` earns one
 * write back, so a program that prints now and then is never held.
 */
const QUICK_WRITES = 500;
const HOLD_MS = 40;

/** One run's prints: `send` gets the items of one message. */
export function printer(send: (items: Item[]) => void) {
  /** What waits, in the order written: one text until the stream changes. */
  let held: { stream: Stream; text: string }[] = [];
  let left = QUICK_WRITES;
  let counted = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    const items = held.flatMap((data): Item[] =>
      data.text === "" ? [] : [{ kind: "text/x-ansi", data }],
    );
    held = [];
    if (items.length > 0) send(items);
  };

  /** Sends what waits if a write is left; else once one is earned, when the worker is free. */
  const due = (): void => {
    timer = undefined;
    const now = performance.now();
    left = Math.min(QUICK_WRITES, left + (now - counted) / HOLD_MS);
    counted = now;
    const last = held.at(-1);
    if (!last) return;
    if (left < 1) {
      timer = setTimeout(due, Math.ceil((1 - left) * HOLD_MS));
      return;
    }
    left -= 1;
    // The first half of a surrogate pair waits for the second: the next write has it.
    const half = /[\ud800-\udbff]$/.exec(last.text)?.[0] ?? "";
    last.text = last.text.slice(0, last.text.length - half.length);
    flush();
    if (half !== "") held = [{ stream: last.stream, text: half }];
  };

  return {
    print(stream: Stream, text: string): void {
      if (text === "") return;
      const last = held.at(-1);
      if (last?.stream === stream) last.text += text;
      else held.push({ stream, text });
      if (timer === undefined || performance.now() - counted >= HOLD_MS) {
        clearTimeout(timer);
        due();
      }
    },
    /** Sends all that waits, now: it comes before anything else the run says. */
    flush,
    /** Drops what waits: the host has cancelled the run. */
    drop(): void {
      held = [];
      clearTimeout(timer);
    },
  };
}
