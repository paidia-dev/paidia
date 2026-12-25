// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Admission,
  type AdmissionLimits,
  type Entry,
  type Need,
  QueueTimeout,
} from "./admission.ts";

const limits = (over: Partial<AdmissionLimits> = {}): AdmissionLimits => ({
  jails: 2,
  totalMemoryMiB: 1024,
  totalPids: 256,
  sessionsPerClient: 3,
  startsPerMinute: 5,
  queuePlaces: 2,
  queueSeconds: 1,
  ...over,
});

const admission = (over: Partial<AdmissionLimits> = {}) =>
  new Admission(limits(over), {
    greetings: 3,
    greetingsPerAddress: 2,
    shareMsPerSecond: 50,
    shareBurstMs: 100,
  });

const small: Need = { memoryMiB: 1, pids: 1 };
const entry = (a: Admission, client: string, need = small): Entry => {
  const e = a.enter(client, need);
  if ("refused" in e) throw new Error(`refused: ${e.refused}`);
  return e;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("pre-auth sockets", () => {
  it("are capped per address and in all: the one that has waited longest without a hello makes room", () => {
    const a = admission();
    const out: string[] = [];
    const greet = (address: string, name: string) => a.preauth(address, () => out.push(name));
    const one = greet("1.1.1.1", "one");
    const two = greet("1.1.1.1", "two");
    // An address that has its own places pushes nobody out.
    expect(greet("1.1.1.1", "three")).toBeUndefined();
    const other = greet("2.2.2.2", "other");
    expect(out).toEqual([]);
    if (one) one.heard = true;
    const next = greet("3.3.3.3", "next");
    expect(out).toEqual(["two"]);
    // The place is freed once, and by whom it was pushed out no more.
    two?.release();
    for (const greeting of [other, next]) if (greeting) greeting.heard = true;
    expect(greet("4.4.4.4", "last")).toBeUndefined();
    one?.release();
    one?.release();
    expect(greet("1.1.1.1", "again")).toBeDefined();
    expect(greet("4.4.4.4", "last")).toBeDefined();
    expect(out).toEqual(["two", "again"]);
  });
});

describe("the budgets", () => {
  it.each(["memoryMiB", "pids"] as const)(
    "count what each jail applies for, %s: one that takes all of it leaves none, first in first out",
    async (which) => {
      const a = admission({ jails: 4, queuePlaces: 3 });
      const all = { memoryMiB: 1024, pids: 256 }[which];
      const take = (client: string, share: number) =>
        entry(a, client, { ...small, [which]: all * share });
      const big = take("a", 1);
      await big.ready;
      const [half, other] = [take("b", 0.5), take("c", 0.5)];
      expect([half.place(), other.place()]).toEqual([1, 2]);
      big.release();
      await half.ready;
      await other.ready;
      expect(a.promised[which]).toBe(all);
      half.release();
      other.release();
      // Larger than the budget: it runs alone, not forever in the queue.
      const huge = take("d", 4);
      await huge.ready;
      expect(take("e", 0.5).place()).toBe(1);
    },
  );

  it("let one that would fit wait behind one that does not, and refuse it where the queue is full", () => {
    const a = admission({ jails: 4, queuePlaces: 1 });
    entry(a, "a", { memoryMiB: 600, pids: 1 });
    expect(entry(a, "b", { memoryMiB: 600, pids: 1 }).place()).toBe(1);
    expect(a.enter("c", small)).toMatchObject({ refused: "queue-full" });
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
    expect(a.enter("c", small)).toMatchObject({ refused: "queue-full" });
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
    expect(a.enter("a", small)).toMatchObject({ refused: "client-limit" });
    expect(a.enter("b", small)).not.toHaveProperty("refused");
  });

  it("are limited in a minute per client, with a retry time, and the window slides", () => {
    const a = admission({ jails: 100, sessionsPerClient: 100, startsPerMinute: 2 });
    entry(a, "a").release();
    entry(a, "a").release();
    const refused = a.enter("a", small);
    expect(refused).toMatchObject({ refused: "rate" });
    expect("retrySeconds" in refused && refused.retrySeconds).toBeCloseTo(60, 0);
    vi.advanceTimersByTime(60_001);
    expect(a.enter("a", small)).not.toHaveProperty("refused");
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

describe("a client's share of the thread", () => {
  it("is used up by what reading its messages took in all its sessions, and comes back with time", () => {
    const a = admission({ jails: 4 });
    const [one, two, other] = [entry(a, "a"), entry(a, "a"), entry(a, "b")];
    one.reading.took(50);
    expect(two.reading.left()).toBe(true);
    // A message is read whole: the share is overdrawn, by 40 ms.
    two.reading.took(90);
    expect([one.reading.left(), two.reading.left(), other.reading.left()]).toEqual([
      false,
      false,
      true,
    ]);
    vi.advanceTimersByTime(800);
    expect(one.reading.left()).toBe(false);
    vi.advanceTimersByTime(201);
    expect(one.reading.left()).toBe(true);
    // No more is saved up than `shareBurstMs`.
    vi.advanceTimersByTime(60_000);
    one.reading.took(99);
    expect(two.reading.left()).toBe(true);
    two.reading.took(1);
    expect(one.reading.left()).toBe(false);
    // What its workers write is counted apart.
    expect(one.relaying.left()).toBe(true);
  });
});
