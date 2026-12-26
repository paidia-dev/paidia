/**
 * What follows the cursor (docs/plan.md D95): the `follow` feature's follower over a stand-in of
 * its host, and the table's row, which loads it for any package with an output that follows the
 * cursor, one that does not step too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SUPERSEDED } from "../../kernel/index.ts";
import type { Manifest } from "../../protocol/index.ts";
import type { CoreFeature, CorePort } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { FOLLOW_DELAY, type FollowApi, follow, follower } from "./follow.ts";
import { FEATURES } from "./table.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A stand-in of the feature's host and port: outputs, which of them ran, the runs asked, the options. */
function fakeHost(options: { followDelayMs?: number } = {}) {
  const disposers: (() => void)[] = [];
  const runs: { output: string; range?: unknown; signal: AbortSignal; by: unknown }[] = [];
  const opts = { ...options };
  const host = {
    model: {
      outputs: [
        { id: "graph", follow: "cursor" },
        { id: "run", follow: undefined },
        { id: "shown", follow: "cursor" },
      ],
      snapshot: {} as { checked?: unknown },
      run: (output: string, o: { range?: unknown; signal: AbortSignal; by: unknown }) => {
        runs.push({ output, ...o });
        return Promise.resolve();
      },
    },
    options: () => opts,
    onDispose: (run: () => void) => disposers.push(run),
  } as unknown as FeatureHost;
  return {
    host,
    core: { ran: (id: string) => id !== "shown", shows: () => "shown" } as unknown as CorePort,
    runs,
    opts,
    dispose: () => {
      for (const run of disposers) run();
    },
  };
}

const asked = (runs: { output: string; range?: unknown }[]) => runs.map((r) => [r.output, r.range]);

describe("the follow feature", () => {
  it("is loaded for a package with an output that follows the cursor, whether or not it steps", () => {
    const row = FEATURES.find((r) => r.name === "follow");
    const manifest = (follow?: "cursor") =>
      ({
        workers: [{ id: "w", serves: ["outputs"], variants: [{ runtime: "js", entry: "w.js" }] }],
        outputs: [{ id: "graph", needs: "position", ...(follow && { follow }) }],
      }) as unknown as Manifest;
    expect(row?.when.manifest?.(manifest("cursor"), {} as never)).toBe(true);
    expect(row?.when.manifest?.(manifest(), {} as never)).toBe(false);
  });

  it("adds its editor part once an output that follows the cursor has a live run, not before and not when seeded", () => {
    const fake = fakeHost();
    // `graph`'s run: none, then a seeded result (stored or precomputed), then a run of its own.
    let live = false;
    const listeners = new Set<() => void>();
    const parts: unknown[] = [];
    fake.core.ran = (id) => id === "graph" && live;
    Object.assign(fake.host.model, {
      select: <T>(pick: (s: unknown) => T) => ({
        get: () => pick({}),
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      }),
    });
    Object.assign(fake.host, { editor: { part: (part: unknown) => parts.push(part) } });
    const tell = () => {
      for (const listener of [...listeners]) listener();
    };
    (follow as CoreFeature<FollowApi>).install(fake.host, fake.core);
    tell();
    expect(parts).toEqual([]);
    // Seeded: the snapshot says `ok`, but the model's run is not live.
    tell();
    expect(parts).toEqual([]);
    live = true;
    tell();
    tell();
    expect(parts).toHaveLength(1);
    fake.dispose();
    expect(listeners.size).toBe(0);
  });

  it("produces the live outputs that follow the cursor once it rests, each request superseding the last", () => {
    const fake = fakeHost();
    const follow = follower(fake.host, fake.core);
    follow.moved();
    vi.advanceTimersByTime(FOLLOW_DELAY - 1);
    follow.moved();
    vi.advanceTimersByTime(FOLLOW_DELAY - 1);
    expect(fake.runs).toEqual([]);
    vi.advanceTimersByTime(1);
    // Only the live output that follows the cursor, at the selection.
    expect(asked(fake.runs)).toEqual([["graph", undefined]]);
    follow.moved();
    vi.advanceTimersByTime(FOLLOW_DELAY);
    // Given up, not stopped: its worker is not restarted for it (D180).
    expect(fake.runs[0]?.signal.reason).toBe(SUPERSEDED);
    fake.dispose();
    expect(fake.runs[1]?.signal.reason).toBe(SUPERSEDED);
  });

  it("shows what a check reached from the reader's first step on, and is the site's plain call before (D249)", () => {
    const fake = fakeHost();
    const follow = follower(fake.host, fake.core);
    follow.hold(1);
    Object.assign(fake.host.model.snapshot, { checked: { from: 0, to: 2 } });
    follow.hold(2);
    Object.assign(fake.host.model.snapshot, { checked: undefined });
    follow.release();
    vi.advanceTimersByTime(FOLLOW_DELAY);
    expect(fake.runs.map(({ by }) => by)).toEqual(["site", "shown", "shown"]);
    fake.dispose();
  });

  it("holds a place at once, which the cursor does not move until it is released", () => {
    const fake = fakeHost();
    const follow = follower(fake.host, fake.core);
    follow.hold(9);
    expect(asked(fake.runs)).toEqual([["graph", { from: 9, to: 9 }]]);
    // The same place again asks nothing; the cursor moves nothing while it is held.
    follow.hold(9);
    follow.moved();
    vi.advanceTimersByTime(10 * FOLLOW_DELAY);
    expect(fake.runs).toHaveLength(1);
    follow.hold(17);
    expect(fake.runs[0]?.signal.aborted).toBe(true);
    // Released: the cursor again, once it rests.
    follow.release();
    vi.advanceTimersByTime(FOLLOW_DELAY);
    expect(asked(fake.runs).map(([, range]) => range)).toEqual([
      { from: 9, to: 9 },
      { from: 17, to: 17 },
      undefined,
    ]);
  });

  it("waits `followDelayMs` as the options say now; 0 at once", () => {
    const fake = fakeHost({ followDelayMs: 40 });
    const follow = follower(fake.host, fake.core);
    follow.moved();
    vi.advanceTimersByTime(40);
    expect(fake.runs).toHaveLength(1);
    // Live: `update()` changed it.
    fake.opts.followDelayMs = 600;
    follow.moved();
    vi.advanceTimersByTime(599);
    expect(fake.runs).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(fake.runs).toHaveLength(2);
    fake.opts.followDelayMs = 0;
    follow.moved();
    vi.advanceTimersByTime(0);
    expect(fake.runs).toHaveLength(3);
  });
});
