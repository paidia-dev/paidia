// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Admission, type AdmissionLimits, type Entry, QueueTimeout } from "./admission.ts";

const limits = (over: Partial<AdmissionLimits> = {}): AdmissionLimits => ({
  jails: 2,
  totalMemoryMiB: 1024,
  sessionsPerClient: 3,
  startsPerMinute: 5,
  queuePlaces: 2,
  queueSeconds: 1,
  ...over,
});

const admission = (over: Partial<AdmissionLimits> = {}) =>
  new Admission(limits(over), { greetings: 3, greetingsPerAddress: 2 });

const entry = (a: Admission, client: string): Entry => {
  const e = a.enter(client);
  if ("refused" in e) throw new Error(`refused: ${e.refused}`);
  return e;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("pre-auth sockets", () => {
  it("are capped per address and in all, and a release frees the slot", () => {
    const a = admission();
    const one = a.preauth("1.1.1.1");
    expect(a.preauth("1.1.1.1")).toBeDefined();
    expect(a.preauth("1.1.1.1")).toBeUndefined();
    expect(a.preauth("2.2.2.2")).toBeDefined();
    expect(a.preauth("3.3.3.3")).toBeUndefined();
    one?.();
    one?.();
    expect(a.preauth("3.3.3.3")).toBeDefined();
  });
});

describe("the memory budget", () => {
  it("counts each jail's applied memory: a jail of two defaults takes two slots, first in first out", async () => {
    const a = admission({ jails: 4, queuePlaces: 4 });
    const take = (client: string, memoryMiB: number) => {
      const e = a.enter(client, memoryMiB);
      if ("refused" in e) throw new Error(`refused: ${e.refused}`);
      return e;
    };
    const big = take("a", 1024);
    await big.ready;
    const small = take("b", 512);
    const other = take("c", 512);
    expect([small.place(), other.place()]).toEqual([1, 2]);
    big.release();
    await small.ready;
    await other.ready;
    expect(a.running).toBe(2);
    // Larger than the budget: it runs alone, not forever in the queue.
    small.release();
    other.release();
    const huge = take("d", 4096);
    await huge.ready;
    expect(take("e", 512).place()).toBe(1);
  });
});

describe("hellos", () => {
  it("run up to the jail limit, then wait in order with their places", async () => {
    const a = admission();
    const first = entry(a, "a");
    const second = entry(a, "b");
    await first.ready;
    await second.ready;
    const third = entry(a, "c");
    const fourth = entry(a, "d");
    const places: number[] = [];
    fourth.onPlace((p) => places.push(p));
    expect([third.place(), fourth.place()]).toEqual([1, 2]);
    first.release();
    await third.ready;
    expect(third.place()).toBe(0);
    expect(places).toEqual([1]);
    expect(a.running).toBe(2);
    expect(a.waiting).toBe(1);
  });

  it("are refused when the queue is full", () => {
    const a = admission({ jails: 1, queuePlaces: 1 });
    entry(a, "a");
    entry(a, "b");
    expect(a.enter("c")).toMatchObject({ refused: "queue-full" });
  });

  it("fail with a timeout after queueSeconds and leave the queue", async () => {
    const a = admission({ jails: 1 });
    entry(a, "a");
    const waiting = entry(a, "b");
    const outcome = waiting.ready.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await outcome).toBeInstanceOf(QueueTimeout);
    expect(a.waiting).toBe(0);
  });

  it("count a client's queued hellos against its cap, so sockets cannot be parked", () => {
    const a = admission({ jails: 1, sessionsPerClient: 2, queuePlaces: 10 });
    entry(a, "a");
    entry(a, "a");
    expect(a.enter("a")).toMatchObject({ refused: "client-limit" });
    expect(a.enter("b")).not.toHaveProperty("refused");
  });

  it("are limited in a minute per client, with a retry time, and the window slides", () => {
    const a = admission({ jails: 100, sessionsPerClient: 100, startsPerMinute: 2 });
    entry(a, "a").release();
    entry(a, "a").release();
    const refused = a.enter("a");
    expect(refused).toMatchObject({ refused: "rate" });
    expect("retrySeconds" in refused && refused.retrySeconds).toBeCloseTo(60, 0);
    vi.advanceTimersByTime(60_001);
    expect(a.enter("a")).not.toHaveProperty("refused");
  });

  it("free a slot once, however often released", async () => {
    const a = admission({ jails: 1 });
    const first = entry(a, "a");
    const second = entry(a, "b");
    first.release();
    first.release();
    await second.ready;
    expect(a.running).toBe(1);
    second.release();
    expect(a.running).toBe(0);
  });
});
