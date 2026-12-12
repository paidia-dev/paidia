// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { type LimitSettings, readSettings } from "./limits.ts";
import type { JailLimits } from "./sandbox.ts";
import { readLimits } from "./sandboxes.ts";
import { defaultLimits, type RemoteLimits } from "./server.ts";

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

  it("takes the defaults, the NixOS module's example, and nothing", async () => {
    const defaults = defaultLimits(8, 16 * 1024 ** 3);
    const example = {
      caps: { memoryMiB: 2048 },
      defaults: { memoryMiB: 1024 },
      floors: { memoryMiB: 64 },
      perClient: 4,
    };
    for (const value of [defaults, example, {}])
      expect(await readLimits(await limitsFile(value))).toEqual(value);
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
