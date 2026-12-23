// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readSecretFile } from "./configure.ts";
import {
  readListen,
  readSettings,
  readSettingsFile,
  type Settings,
  settingsFaults,
} from "./settings.ts";

/** A file holding `text`. */
async function fileOf(text: string): Promise<string> {
  const path = join(await mkdtemp(join(tmpdir(), "settings-")), "file");
  await writeFile(path, text);
  return path;
}

describe("the settings file", () => {
  it.each([
    ["an unknown key", { orgins: [] }, "orgins: unexpected key"],
    ["an unknown limit", { limits: { perCleint: 4 } }, "limits.perCleint: unexpected key"],
    [
      "an unknown key of a jail",
      { limits: { caps: { memoryMB: 4096 } } },
      "limits.caps.memoryMB: unexpected key",
    ],
    ["a negative number", { limits: { queuePlaces: -1 } }, "limits.queuePlaces: less than 0"],
    [
      "a string for a number",
      { limits: { jails: "4" } },
      "limits.jails: expected a finite number, got a string",
    ],
    ["a fraction", { limits: { jails: 1.5 } }, "limits.jails: expected an integer"],
    ["a delay no timer keeps", { stopSeconds: 2 ** 31 }, "stopSeconds: more than 2147483"],
    [
      "more memory than a cgroup takes",
      { limits: { caps: { memoryMiB: 1e308 } } },
      "limits.caps.memoryMiB: more than 8589934592",
    ],
    [
      "a wall clock no timer keeps",
      { limits: { floors: { wallSeconds: 2 ** 31 } } },
      "limits.floors.wallSeconds: more than 2147483",
    ],
    [
      "fewer tasks than a jail starts with",
      { limits: { caps: { pids: 4 } } },
      "limits.caps.pids: less than 8",
    ],
    ["what is no object", [16], "(root): expected an object, got an array"],
  ])("is refused with %s, naming the file and the key", async (_, value, message) => {
    const file = await fileOf(JSON.stringify(value));
    await expect(readSettingsFile(file)).rejects.toThrow(`${file}: ${message}`);
  });

  it("is refused when it is not JSON, naming the file and quoting none of it", async () => {
    const file = await fileOf("9f3c5a7be2d14c0a8b6f1e2d3c4b5a69");
    await expect(readSettingsFile(file)).rejects.toThrow(new Error(`${file}: not JSON`));
  });

  it("is a copy, each getter read once: what was checked is what applies", () => {
    let reads = 0;
    const limits = {
      get jails() {
        return reads++ === 0 ? 5 : -7;
      },
    };
    const settings = readSettings({ limits }, "f");
    expect([settings.limits?.jails, settings.limits?.jails, reads]).toEqual([5, 5, 1]);
  });
});

describe("the settings together", () => {
  const base: Settings = { engines: ["/engines"], tickets: "off" };

  it("say who may start an engine, or what is missing for it", () => {
    expect(settingsFaults(base)).toEqual([]);
    expect(settingsFaults({ engines: ["e"], ticketSecretFile: "s" })).toEqual([]);
    const [unsaid] = settingsFaults({ engines: ["e"] });
    expect(unsaid).toContain("--ticket-secret-file");
    expect(unsaid).toContain("--tickets off");
    expect(settingsFaults({ engines: ["e"], tickets: "optional" })).toEqual([
      "tickets: optional needs ticketSecretFile",
    ]);
    expect(settingsFaults({ ...base, ticketSecretFile: "s" })).toEqual([
      "tickets: off, and ticketSecretFile names a secret: keep one",
    ]);
    // A remote that makes its own secret needs neither word.
    expect(settingsFaults({ engines: ["e"] }, true)).toEqual([]);
    expect(settingsFaults({ engines: ["e"], jail: "unsafe-process" })).toEqual([]);
  });

  it("keep the jail that holds nothing on loopback, with a ticket of every reader and no proxy", () => {
    const unsafe: Settings = { engines: ["e"], jail: "unsafe-process" };
    for (const listen of ["127.0.0.1:0", "[::1]:8081", "localhost:1"])
      expect(settingsFaults({ ...unsafe, listen })).toEqual([]);
    for (const [over, key] of [
      [{ listen: "0.0.0.0:8081" }, "listen"],
      [{ listen: "[::]:8081" }, "listen"],
      [{ tickets: "off" }, "tickets"],
      [{ tickets: "optional", ticketSecretFile: "s" }, "tickets"],
      [{ trustedProxies: ["127.0.0.1/32"] }, "trustedProxies"],
    ] as const)
      expect(settingsFaults({ ...unsafe, ...over } as never)).toEqual([
        expect.stringMatching(new RegExp(`^${key}: jail unsafe-process`)),
      ]);
  });

  it("name every fault, each with its key", () => {
    expect(
      settingsFaults({
        tickets: "off",
        origins: ["*", "https://example.org/"],
        listen: "8081",
        publicUrl: "https://example.org/remote/",
        limits: { caps: { memoryMiB: 64 }, floors: { memoryMiB: 128 } },
      }).map((fault) => fault.split(/[: ]/)[0]),
    ).toEqual(["engines", "origins", "origins", "listen", "publicUrl", "limits.floors.memoryMiB"]);
  });

  it.each([
    [{ trustedProxies: ["localhost"] }, 'trustedProxies: "localhost" is not an address'],
    [{ trustedProxies: ["127.0.0.1/99"] }, 'trustedProxies: "127.0.0.1/99" is not an address'],
    [{ trustedProxies: ["10.0.0.0/"] }, 'trustedProxies: "10.0.0.0/" is not an address'],
    [{ mounts: ["relative"] }, 'mounts: "relative" is not an absolute path written plainly'],
    [{ mounts: ["/"] }, 'mounts: "/" is the whole file system'],
    [{ mounts: [] }, "mounts: the list is empty"],
  ])("name what the start would refuse in the text alone: %j", (over, fault) => {
    expect(settingsFaults({ ...base, ...over })).toEqual([expect.stringContaining(fault)]);
  });

  it("ask for the pages' URL where a ticket could not fit the address it listens on", () => {
    const signed: Settings = { engines: ["e"], ticketSecretFile: "s" };
    const publicUrl = "wss://example.org/remote/";
    for (const over of [
      { trustedProxies: ["127.0.0.1", "fd00::/8"] },
      { listen: "0.0.0.0:8081" },
      { listen: "[::]:8081" },
      // The same address, written another way.
      { listen: "[::ffff:0.0.0.0]:8081" },
      { listen: "[0:0::0]:8081" },
    ]) {
      expect(settingsFaults({ ...signed, ...over })).toEqual([
        expect.stringMatching(/^publicUrl: tickets need it /),
      ]);
      expect(settingsFaults({ ...signed, ...over, publicUrl })).toEqual([]);
      // An open remote reads no ticket.
      expect(settingsFaults({ ...base, ...over })).toEqual([]);
    }
  });

  it("read an address with its port, IPv6 in brackets, and no host that the system would read its own way", () => {
    expect(readListen("[::1]:80")).toEqual({ host: "::1", port: 80 });
    expect(readListen("localhost:80")).toEqual({ host: "localhost", port: 80 });
    for (const text of ["::1:80", "127.0.0.1", "127.0.0.1:", ":80", "127.0.0.1:99999"])
      expect(readListen(text)).toBeUndefined();
    // `0` and `0.0` are every address to the system, and a name is whatever it resolves to.
    for (const text of ["0:80", "0.0:80", "host.example:80", "[127.0.0.1]:80", "[localhost]:80"])
      expect(readListen(text)).toBeUndefined();
  });
});

describe("the ticket secret file", () => {
  const hex = "ab".repeat(32);

  it("is hex of at least 32 bytes, with one newline after it at most", async () => {
    for (const text of [hex, `${hex}\n`])
      expect([...(await readSecretFile(await fileOf(text)))]).toEqual(Array(32).fill(0xab));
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
    const file = await fileOf(text);
    const error = await readSecretFile(file).then(
      () => undefined,
      (e: Error) => e,
    );
    expect(error?.message).toContain(file);
    if (text.length > 6) expect(error?.message).not.toContain(text.trim());
  });
});
