// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { CLOSE_WORDS } from "../protocol/remote.ts";
import {
  checkTasks,
  jailsWithin,
  type LimitSettings,
  limitsWith,
  type RemoteLimits,
} from "./limits.ts";
import type { JailLimits, Limit } from "./sandbox.ts";

describe("the limits in force", () => {
  it("are the built-in ones, with what is set over them, a jail's field by field", () => {
    const room = ({ defaults }: { defaults: JailLimits }) => Math.floor(8192 / defaults.memoryMiB);
    expect(limitsWith({}, room)).toMatchObject({ jails: 16, totalMemoryMiB: 8192 });
    const set = limitsWith(
      { defaults: { memoryMiB: 1024 }, caps: { memoryMiB: 2048 }, queueSeconds: 5 },
      room,
    );
    expect(set).toMatchObject({ jails: 8, totalMemoryMiB: 8192, queueSeconds: 5, queuePlaces: 16 });
    expect(set.defaults).toMatchObject({ memoryMiB: 1024, wallSeconds: 1800, diskMiB: 64 });
    expect(set.caps).toMatchObject({ memoryMiB: 2048, wallSeconds: 7200, diskMiB: 1024 });
  });

  it("have a row for each: what is enforced can be set", () => {
    type Jails = "caps" | "defaults" | "floors";
    expectTypeOf<LimitSettings>().toEqualTypeOf<
      Partial<Omit<RemoteLimits, Jails> & Record<Jails, Partial<JailLimits>>>
    >();
  });
});

describe("the tasks", () => {
  it("of every jail at its cap and the supervisor's are refused above the service's pids.max", () => {
    const caps = limitsWith({}, () => 1).caps;
    // 63 jails of 128 tasks and the supervisor's 64 are 8128: TasksMax=8192 holds them.
    expect(jailsWithin(128, 8192)).toBe(63);
    expect(() => checkTasks({ caps, jails: 63 }, 8192)).not.toThrow();
    expect(() => checkTasks({ caps, jails: 64 }, 8192)).toThrow(
      "limits.jails (64) times limits.caps.pids (128), and the supervisor's 64, are more than the service's pids.max (8192)",
    );
    expect(() => checkTasks({ caps, jails: 1000 }, Infinity)).not.toThrow();
  });
});

describe("the words of a limit that ended a session (4507)", () => {
  it("name only what the remote enforces: each is sent, and nothing else is", async () => {
    expectTypeOf<Limit>().toEqualTypeOf<(typeof CLOSE_WORDS)[4507][number]>();
    // Where a limit is named: the session's own clocks and output, and the jail's cgroup.
    const sources = await Promise.all(
      ["session.ts", "bubblewrap.ts"].map((name) =>
        readFile(join(import.meta.dirname, name), "utf8"),
      ),
    );
    const sent = sources.flatMap((text) => [
      ...[...text.matchAll(/#limit\("([a-z-]+)"\)/g)].map((m) => m[1]),
      ...[...text.matchAll(/\bhit = "([a-z-]+)"/g)].map((m) => m[1]),
    ]);
    expect([...new Set(sent)].sort()).toEqual([...CLOSE_WORDS[4507]].sort());
  });
});
