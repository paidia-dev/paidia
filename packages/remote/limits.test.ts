// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { CLOSE_WORDS } from "../protocol/remote.ts";
import {
  fitting,
  LIMITS,
  type LimitSettings,
  limitsWith,
  type RemoteLimits,
  roomFor,
  SESSION_MIB,
  SUPERVISOR,
} from "./limits.ts";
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

  it("leave a jail for another reader where few run at once, by their number or their memory, and a reader two", () => {
    const most = (settings: LimitSettings, over: Partial<typeof room> = {}) =>
      limitsWith(settings, { ...room, ...over }).sessionsPerClient;
    expect([1, 2, 4, 9, 32].map((jails) => most({ jails }))).toEqual([2, 2, 3, 8, 8]);
    expect(most({ jails: 32 }, { totalMemoryMiB: 3712 })).toBe(6);
    expect(most({ jails: 4, sessionsPerClient: 4 })).toBe(4);
  });

  it("have a row for each: what is enforced can be set", () => {
    type Jails = "caps" | "defaults" | "floors";
    expectTypeOf<LimitSettings>().toEqualTypeOf<
      Partial<Omit<RemoteLimits, Jails> & Record<Jails, Partial<JailLimits>>>
    >();
  });
});

describe("the room for jails", () => {
  it("is what the service may use, less the remote's own, and each jail takes what is held of its session", () => {
    // 8 GB and TasksMax=8192.
    const room = roomFor({ memoryMiB: 8192, tasks: 8192 }, 4);
    expect(room).toEqual({ jails: 4, totalMemoryMiB: 8000, totalPids: 8128 });
    // The document prints it.
    expect(LIMITS.totalMemoryMiB.default).toContain(`less ${SUPERVISOR.memoryMiB} for the remote`);
    expect(LIMITS.totalMemoryMiB.description).toContain(`its limit and ${SESSION_MIB} for what`);
    const limits = limitsWith({}, room);
    expect(fitting(limits, {})).toBe(4);
    expect(fitting(limits, { memoryMiB: 2048 })).toBe(3);
    // With three quarters of the memory, as the NixOS module gives the unit: two.
    const quarters = limitsWith({}, roomFor({ memoryMiB: 6144, tasks: 8192 }, 4));
    expect(quarters.totalMemoryMiB).toBe(5952);
    expect(fitting(quarters, { memoryMiB: 2048 })).toBe(2);
    // More than there is of memory runs alone; more processes than may be is refused.
    expect(fitting(limitsWith({ totalMemoryMiB: 1024 }, room), { memoryMiB: 2048 })).toBe(1);
    expect(fitting(limitsWith({ totalPids: 1024 }, room), { pids: 512 })).toBe(2);
    expect(fitting(limits, { pids: 513 })).toBe(0);
    expect(fitting(limitsWith({ totalPids: 400 }, room), { pids: 512 })).toBe(0);
  });

  it("follows the memory where the CPUs would run more jails than it holds", () => {
    const run = (memoryMiB: number) =>
      fitting(limitsWith({}, roomFor({ memoryMiB, tasks: 65536 }, 256)), {});
    expect([1024, 4096, 8192].map(run)).toEqual([1, 7, 15]);
  });

  it("fails the start where the service holds no jail, naming its limit", () => {
    expect(() => roomFor({ memoryMiB: 8192, tasks: 70 }, 4)).toThrow(/pids\.max \(70\).*TasksMax=/);
    expect(() => roomFor({ memoryMiB: 192, tasks: 8192 }, 4)).toThrow(/192 MiB.*MemoryMax=/);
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
