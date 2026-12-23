import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createHold, INDICATOR_DELAY_MS, INDICATOR_MINIMUM_MS } from "./hold.ts";
import type { Activity } from "./status.ts";

const busy = (text = "Downloading", fraction?: number): Activity => ({
  kind: "busy",
  text,
  ...(fraction === undefined ? {} : { fraction }),
});
const failed: Activity = { kind: "failed", text: "Could not run." };
const none: Activity = { kind: "none", text: "" };

describe("the indicator's hold", () => {
  const seen: Activity["kind"][] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    seen.length = 0;
  });
  afterEach(() => vi.useRealTimers());
  const make = () => createHold((a) => seen.push(a.kind));

  test("the numbers", () => {
    expect(INDICATOR_DELAY_MS).toBe(500);
    expect(INDICATOR_MINIMUM_MS).toBe(600);
  });

  test("a wait shorter than the delay shows nothing", () => {
    const hold = make();
    hold.set(busy());
    vi.advanceTimersByTime(INDICATOR_DELAY_MS - 1);
    hold.set(none);
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual([]);
  });

  test("a longer wait shows after the delay, and stays the minimum after it ends", () => {
    const hold = make();
    hold.set(busy());
    vi.advanceTimersByTime(INDICATOR_DELAY_MS);
    expect(seen).toEqual(["busy"]);
    vi.advanceTimersByTime(100);
    hold.set(none);
    vi.advanceTimersByTime(INDICATOR_MINIMUM_MS - 100 - 1);
    expect(seen).toEqual(["busy"]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(["busy", "none"]);
  });

  test("a wait that outlasted the minimum goes at once", () => {
    const hold = make();
    hold.set(busy());
    vi.advanceTimersByTime(INDICATOR_DELAY_MS + INDICATOR_MINIMUM_MS + 1);
    hold.set(none);
    expect(seen).toEqual(["busy", "none"]);
  });

  test("progress updates what shows without a new delay", () => {
    const shown: (number | undefined)[] = [];
    const hold = createHold((a) => shown.push(a.fraction));
    hold.set(busy("a", 0.1));
    vi.advanceTimersByTime(INDICATOR_DELAY_MS);
    hold.set(busy("a", 0.5));
    expect(shown).toEqual([0.1, 0.5]);
  });

  test("the latest activity is what shows after the delay", () => {
    const shown: string[] = [];
    const hold = createHold((a) => shown.push(a.text));
    hold.set(busy("one"));
    vi.advanceTimersByTime(200);
    hold.set(busy("two"));
    vi.advanceTimersByTime(INDICATOR_DELAY_MS);
    expect(shown).toEqual(["two"]);
  });

  test("a failure shows at once and stays; a new busy period clears it", () => {
    const hold = make();
    hold.set(busy());
    hold.set(failed);
    expect(seen).toEqual(["failed"]);
    vi.advanceTimersByTime(60_000);
    expect(seen).toEqual(["failed"]);
    hold.set(busy());
    expect(seen).toEqual(["failed", "none"]);
    vi.advanceTimersByTime(INDICATOR_DELAY_MS);
    expect(seen).toEqual(["failed", "none", "busy"]);
  });

  test("a busy period that resumes inside the minimum keeps the indicator", () => {
    const hold = make();
    hold.set(busy());
    vi.advanceTimersByTime(INDICATOR_DELAY_MS);
    hold.set(none);
    vi.advanceTimersByTime(100);
    hold.set(busy());
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual(["busy"]);
  });

  test("disposing cancels what waits", () => {
    const hold = make();
    hold.set(busy());
    hold.dispose();
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual([]);
  });
});
