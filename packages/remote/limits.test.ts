// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { CLOSE_WORDS } from "../protocol/remote.ts";
import { fitting, type LimitSettings, limitsWith, type RemoteLimits, roomFor } from "./limits.ts";
import type { JailLimits, Limit } from "./sandbox.ts";

describe("the limits in force", () => {
  const room = { jails: 4, totalMemoryMiB: 7936, totalPids: 8128 };

  it("are the built-in ones, with what is set over them, a jail's field by field", () => {
    expect(limitsWith({}, room)).toMatchObject(room);
    const set = limitsWith(
      { jails: 8, defaults: { memoryMiB: 1024 }, caps: { memoryMiB: 2048 }, queueSeconds: 5 },
      room,
    );
    expect(set).toMatchObject({ jails: 8, totalMemoryMiB: 7936, queueSeconds: 5, queuePlaces: 16 });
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

describe("the room for jails", () => {
  it("is what the service may use, less the remote's own, and at most two for a processor", () => {
    // Two processors, 8 GB and TasksMax=8192.
    const room = roomFor({ memoryMiB: 8192, tasks: 8192 }, 2);
    expect(room).toEqual({ jails: 4, totalMemoryMiB: 7936, totalPids: 8128 });
    const limits = limitsWith({}, room);
    expect(fitting(limits, {})).toBe(4);
    expect(fitting(limits, { memoryMiB: 2048 })).toBe(3);
    // With three quarters of the memory, as the NixOS module gives the unit: two.
    const quarters = limitsWith({}, roomFor({ memoryMiB: 6144, tasks: 8192 }, 2));
    expect(quarters.totalMemoryMiB).toBe(5888);
    expect(fitting(quarters, { memoryMiB: 2048 })).toBe(2);
    // More than there is of memory runs alone; more processes than may be is refused.
    expect(fitting(limitsWith({ totalMemoryMiB: 1024 }, room), { memoryMiB: 2048 })).toBe(1);
    expect(fitting(limitsWith({ totalPids: 1024 }, room), { pids: 512 })).toBe(2);
    expect(fitting(limits, { pids: 513 })).toBe(0);
    expect(fitting(limitsWith({ totalPids: 400 }, room), { pids: 512 })).toBe(0);
  });

  it("fails the start where the service holds no jail, naming its limit", () => {
    expect(() => roomFor({ memoryMiB: 8192, tasks: 70 }, 2)).toThrow(/pids\.max \(70\).*TasksMax=/);
    expect(() => roomFor({ memoryMiB: 200, tasks: 8192 }, 2)).toThrow(/200 MiB.*MemoryMax=/);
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
