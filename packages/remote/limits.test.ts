// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { type LimitSettings, readSettings } from "./limits.ts";
import { CLOSE_WORDS } from "../protocol/remote.ts";
import type { JailLimits, Limit } from "./sandbox.ts";
import { readLimits, readSecretFile } from "./sandboxes.ts";
import {
  checkFloors,
  checkTasks,
  defaultLimits,
  jailsWithin,
  type RemoteLimits,
} from "./server.ts";

/** A limits file holding `value`, as `--limits-file` names it. */
async function limitsFile(value: unknown, text = JSON.stringify(value)): Promise<string> {
  const path = join(await mkdtemp(join(tmpdir(), "limits-")), "limits.json");
  await writeFile(path, text);
  return path;
}

describe("the limits file", () => {
  it.each([
    ["an unknown key", { perCleint: 4 }, "perCleint: unexpected key"],
    ["an unknown key of a jail", { caps: { memoryMB: 4096 } }, "caps.memoryMB: unexpected key"],
    ["a negative number", { queueMax: -1 }, "queueMax: less than 0"],
    ["a string", { up: "1MiB" }, "up: expected a finite number, got a string"],
    ["a fraction", { jails: 1.5 }, "jails: expected an integer"],
    ["a zero that lifts a limit", { up: 0 }, "up: less than 1"],
    ["a delay no timer keeps", { idleMs: 2 ** 31 }, "idleMs: more than 2147483647"],
    ["a ping every millisecond", { pingMs: 0 }, "pingMs: less than 1000"],
    ["a tick too far apart for the CPU limit", { monitorMs: 1000 }, "monitorMs: more than 250"],
    [
      "more memory than a cgroup takes",
      { caps: { memoryMiB: 1e308 } },
      "caps.memoryMiB: more than 8589934592",
    ],
    [
      "a CPU budget no session lasts",
      { caps: { cpuSeconds: 1e308 } },
      "caps.cpuSeconds: more than 2147483",
    ],
    [
      "a wall clock no timer keeps",
      { floors: { wallSeconds: 2 ** 31 } },
      "floors.wallSeconds: more than 2147483",
    ],
    [
      "a busy time no timer keeps",
      { defaults: { busyMs: 2 ** 31 } },
      "defaults.busyMs: more than 2147483647",
    ],
    ["fewer tasks than a jail starts with", { caps: { pids: 4 } }, "caps.pids: less than 8"],
    [
      "more tasks than a cgroup takes",
      { defaults: { pids: 2 ** 22 + 1 } },
      "defaults.pids: more than 4194304",
    ],
    ["what is no object", [16], "(root): expected an object, got an array"],
  ])("is refused with %s, naming the file and the key", async (_, value, message) => {
    const file = await limitsFile(value);
    await expect(readLimits(file)).rejects.toThrow(`${file}: ${message}`);
  });

  it("is refused when it is not JSON, naming the file and quoting none of it", async () => {
    const file = await limitsFile(undefined, "9f3c5a7be2d14c0a8b6f1e2d3c4b5a69");
    await expect(readLimits(file)).rejects.toThrow(new Error(`${file}: not JSON`));
  });

  it("names every key that is wrong, a line each", async () => {
    const file = await limitsFile({ perCleint: 4, up: 0 });
    await expect(readLimits(file)).rejects.toThrow(
      `${file}: up: less than 1\n${file}: perCleint: unexpected key`,
    );
  });

  it("takes the defaults, the NixOS module's example, the bounds of a jail's tasks, and nothing", async () => {
    const defaults = defaultLimits(8, 16 * 1024 ** 3);
    const example = {
      caps: { memoryMiB: 2048 },
      defaults: { memoryMiB: 1024 },
      floors: { memoryMiB: 64 },
      perClient: 4,
    };
    const tasks = { caps: { pids: 2 ** 22 }, defaults: { pids: 8 } };
    for (const value of [defaults, example, tasks, {}])
      expect(await readLimits(await limitsFile(value))).toEqual(value);
  });
});

describe("the floors", () => {
  it("are refused above the remote's own session and idle clocks, which end a session first", () => {
    const base = defaultLimits(8, 16 * 1024 ** 3);
    // The default session is 30 min and the default idle time 10 min: both below their caps.
    expect(() => checkFloors({ ...base, floors: { wallSeconds: 3600 } })).toThrow(
      "limits.floors.wallSeconds (3600 s) is above limits.sessionMs (1800000 ms)",
    );
    expect(() => checkFloors({ ...base, floors: { idleSeconds: 1200 } })).toThrow(
      "limits.floors.idleSeconds (1200 s) is above limits.idleMs (600000 ms)",
    );
    expect(() =>
      checkFloors({
        ...base,
        sessionMs: 3_600_000,
        floors: { wallSeconds: 3600, idleSeconds: 600 },
      }),
    ).not.toThrow();
  });
});

describe("the tasks", () => {
  it("of every jail at its cap and the supervisor's are refused above the service's pids.max", () => {
    const base = defaultLimits(8, 16 * 1024 ** 3);
    // 63 jails of 128 tasks and the supervisor's 64 are 8128: TasksMax=8192 holds them.
    expect(jailsWithin(128, 8192)).toBe(63);
    expect(() => checkTasks({ ...base, jails: 63 }, 8192)).not.toThrow();
    expect(() => checkTasks({ ...base, jails: 64 }, 8192)).toThrow(
      "limits.jails (64) times limits.caps.pids (128), and the supervisor's 64, are more than the service's pids.max (8192)",
    );
    expect(() => checkTasks({ ...base, jails: 1000 }, Infinity)).not.toThrow();
  });
});

describe("settings from code", () => {
  it("are a copy, each getter read once: what was checked is what applies", () => {
    let reads = 0;
    const settings = readSettings(
      {
        get up() {
          return reads++ === 0 ? 5 : -7;
        },
      },
      "limits",
    );
    expect([settings.up, settings.up, reads]).toEqual([5, 5, 1]);
  });
});

describe("the settings' type", () => {
  it("is RemoteLimits' fields, the jail's as partial objects, and nothing else", () => {
    // A field added to RemoteLimits, AdmissionLimits or JailLimits without the schema's row fails here.
    type Jails = "caps" | "defaults" | "floors";
    expectTypeOf<LimitSettings>().toEqualTypeOf<
      Partial<Omit<RemoteLimits, Jails> & Record<Jails, Partial<JailLimits>>>
    >();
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

describe("the ticket secret file", () => {
  const hex = "ab".repeat(32);
  const secretFile = (text: string) => limitsFile(undefined, text);

  it("is hex of at least 32 bytes, with one newline after it at most", async () => {
    for (const text of [hex, `${hex}\n`])
      expect([...(await readSecretFile(await secretFile(text)))]).toEqual(Array(32).fill(0xab));
  });

  it.each([
    ["too short", "abcd"],
    ["empty", ""],
    ["a 0x prefix", `0x${hex}`],
    ["base64", "3fA9q+Zk1v2Wm0aQxR7tYb8eLc5uN4oPpH6sJdKgI0E="],
    ["an odd count of digits", `${hex}a`],
    ["spaces around", ` ${hex}`],
    ["two newlines", `${hex}\n\n`],
  ])("is refused when %s, naming the file and quoting none of it", async (_, text) => {
    const file = await secretFile(text);
    const error = await readSecretFile(file).then(
      () => undefined,
      (e: Error) => e,
    );
    expect(error?.message).toContain(file);
    if (text.length > 6) expect(error?.message).not.toContain(text.trim());
  });
});
