// SPDX-License-Identifier: MIT OR Apache-2.0
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyLimit,
  beforeSchema,
  CLOSE_WORDS,
  canonicalJson,
  checkRemoteSpec,
  closeReason,
  helloSchema,
  MAX_TICKET_SECONDS,
  parseCloseReason,
  REMOTE_SUBPROTOCOLS,
  readBefore,
  remoteVersion,
  type RemoteSpec,
  remoteSpecSchema,
  remoteWorkerSchema,
  sha256Hex,
  signRemoteTicket,
  verifyRemoteTicket,
  workerBuild,
} from "./remote.ts";
import { is } from "./schema.ts";

const hash = "a".repeat(64);
const secret = new Uint8Array(32).fill(7);
const audience = "wss://run.example.org/";

describe("the hello", () => {
  const hello = { paidia: 1, package: "echo", build: hash, worker: "server" };

  it("accepts the shape, with a ticket", () => {
    expect(is(helloSchema, hello)).toBe(true);
    expect(is(helloSchema, { ...hello, ticket: "v1.a.b" })).toBe(true);
  });

  it("is strict: an extra key, a wrong version, a bad hash and a missing field are refused", () => {
    expect(is(helloSchema, { ...hello, extra: 1 })).toBe(false);
    expect(is(helloSchema, { ...hello, paidia: 3 })).toBe(false);
    expect(is(helloSchema, { ...hello, build: "abc" })).toBe(false);
    expect(is(helloSchema, { ...hello, worker: undefined })).toBe(false);
    expect(is(helloSchema, { ...hello, package: "../x" })).toBe(false);
    expect(is(helloSchema, [])).toBe(false);
  });
});

describe("wire version 2", () => {
  const hello = { paidia: 2, package: "echo", build: hash, worker: "server" };

  it("offers .2 before .1 and names the version of each", () => {
    expect([...REMOTE_SUBPROTOCOLS]).toEqual(["paidia-remote.2", "paidia-remote.1"]);
    expect(remoteVersion("paidia-remote.2")).toBe(2);
    expect(remoteVersion("paidia-remote.1")).toBe(1);
    expect(remoteVersion("paidia-remote.3")).toBeUndefined();
    expect(remoteVersion(false)).toBeUndefined();
  });

  it("lets a hello carry lowered limits, strictly", () => {
    expect(is(helloSchema, hello)).toBe(true);
    expect(is(helloSchema, { ...hello, limits: { memoryMiB: 64, wallSeconds: 5 } })).toBe(true);
    expect(is(helloSchema, { ...hello, limits: { memoryMiB: 4 } })).toBe(false);
    expect(is(helloSchema, { ...hello, limits: { busySeconds: 5 } })).toBe(false);
    expect(is(helloSchema, { ...hello, limits: { cpuSeconds: 0 } })).toBe(false);
  });

  it("lets a welcome say what applies", () => {
    const welcome = {
      paidia: 2,
      session: "s",
      resumed: false,
      received: 0,
      limits: {
        upBytes: 1,
        downBytes: 1,
        idleSeconds: 1,
        wallSeconds: 1,
        resumeSeconds: 0,
        memoryMiB: 64,
        cpuSeconds: 5,
      },
      features: [],
    };
    expect(is(beforeSchema, welcome)).toBe(true);
    expect(is(beforeSchema, { paidia: 2, queued: 1 })).toBe(true);
    expect(is(beforeSchema, { ...welcome, limits: { ...welcome.limits, memoryMiB: 0 } })).toBe(
      false,
    );
  });

  it("closes a maintenance refusal with 4503 and a retry time", () => {
    expect(closeReason("maintenance", 30)).toBe("maintenance; retry=30");
    expect(parseCloseReason(4503, "maintenance; retry=30")).toEqual({
      word: "maintenance",
      retrySeconds: 30,
    });
    expect(parseCloseReason(4512, "maintenance")).toBeUndefined();
  });

  it("holds each limit between the floor and the lowest of the page, the engine and the cap", () => {
    expect(applyLimit({ engine: 512, cap: 4096 })).toBe(512);
    expect(applyLimit({ page: 64, engine: 512, cap: 4096 })).toBe(64);
    // A page cannot raise a limit above the engine's request or the cap.
    expect(applyLimit({ page: 9000, engine: 512, cap: 4096 })).toBe(512);
    expect(applyLimit({ page: 9000, engine: 8192, cap: 4096 })).toBe(4096);
    // Nor lower it below the operator's floor.
    expect(applyLimit({ floor: 32, page: 1, engine: 512, cap: 4096 })).toBe(32);
    expect(applyLimit({ floor: 32, engine: 8, cap: 4096 })).toBe(32);
  });
});

describe("the frames before the worker's", () => {
  const welcome = {
    paidia: 1,
    session: "s",
    resumed: false,
    received: 0,
    limits: { upBytes: 1, downBytes: 1, idleSeconds: 1, wallSeconds: 1, resumeSeconds: 0 },
    features: [],
  };

  it("are a queue place or a welcome, strictly", () => {
    expect(is(beforeSchema, { paidia: 1, queued: 3 })).toBe(true);
    expect(is(beforeSchema, welcome)).toBe(true);
    expect(is(beforeSchema, { ...welcome, source: "https://example.org/src" })).toBe(true);
    expect(is(beforeSchema, { paidia: 1, queued: 0 })).toBe(false);
    expect(is(beforeSchema, { paidia: 1, queued: 1, extra: 1 })).toBe(false);
    expect(is(beforeSchema, { ...welcome, extra: 1 })).toBe(false);
    expect(is(beforeSchema, { ...welcome, limits: { upBytes: 1 } })).toBe(false);
  });

  it("are read from their text, and text that is none of them is nothing", () => {
    expect(readBefore('{"paidia":1,"queued":3}')).toEqual({ paidia: 1, queued: 3 });
    expect(readBefore(JSON.stringify(welcome))).toEqual(welcome);
    for (const text of ["", "{", "null", '{"paidia":1,"queued":0}', '{"jsonrpc":"2.0"}'])
      expect(readBefore(text)).toBeUndefined();
  });
});

describe("close reasons", () => {
  it("are a word of the fixed list, with an optional retry time", () => {
    expect(closeReason("queue-full", 9.2)).toBe("queue-full; retry=10");
    expect(parseCloseReason(4503, "queue-full; retry=10")).toEqual({
      word: "queue-full",
      retrySeconds: 10,
    });
    expect(parseCloseReason(4403, "origin")).toEqual({ word: "origin" });
  });

  it("refuse a word of another code, free text and a ticket", () => {
    expect(parseCloseReason(4403, "ticket")).toBeUndefined();
    expect(parseCloseReason(4401, "v1.eyJ.abc")).toBeUndefined();
    expect(parseCloseReason(4507, "memory; retry=x")).toBeUndefined();
    expect(parseCloseReason(1000, "origin")).toBeUndefined();
  });

  it("have only lowercase words", () => {
    for (const words of Object.values(CLOSE_WORDS))
      for (const word of words) expect(word).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});

describe("tickets", () => {
  const now = Date.UTC(2026, 11, 4, 12, 0, 0);

  it("is these bytes for these claims: the vector of docs/remote.md, for another implementation", async () => {
    const key = Uint8Array.from({ length: 32 }, (_, i) => i);
    const ticket = await signRemoteTicket(key, {
      ttlSeconds: 60,
      audience: "wss://example.org/remote/",
      subject: "reader-1",
      now: (1767225600 - 60) * 1000,
    });
    expect(ticket).toBe(
      "v1.eyJleHAiOjE3NjcyMjU2MDAsImF1ZCI6IndzczovL2V4YW1wbGUub3JnL3JlbW90ZS8iLCJzdWIiOiJyZWFkZXItMSJ9.7rbnW6haypdJMrUvkFkO2Ik_54yoi3KF3VPx2kvoc78",
    );
    const document = await readFile(join(import.meta.dirname, "../../docs/remote.md"), "utf8");
    expect(document).toContain(`\n${ticket}\n`);
  });

  it("verify with the secret, the audience and a short life", async () => {
    const ticket = await signRemoteTicket(secret, {
      ttlSeconds: 60,
      audience,
      subject: "reader-1",
      now,
    });
    expect(ticket).toMatch(/^v1\.[\w-]+\.[\w-]+$/);
    const result = await verifyRemoteTicket(secret, ticket, { audience, now: now + 30_000 });
    expect(result).toEqual({
      ok: true,
      claims: { exp: now / 1000 + 60, aud: audience, sub: "reader-1" },
    });
  });

  it("have no algorithm field to choose", async () => {
    const ticket = await signRemoteTicket(secret, { ttlSeconds: 60, audience, now });
    const claims = JSON.parse(
      atob((ticket.split(".")[1] as string).replace(/-/g, "+").replace(/_/g, "/")),
    );
    expect(Object.keys(claims).sort()).toEqual(["aud", "exp"]);
  });

  it("are refused after they expire, for another audience, with another secret or changed", async () => {
    const ticket = await signRemoteTicket(secret, { ttlSeconds: 60, audience, now });
    const check = (t: string, s = secret, a = audience, at = now) =>
      verifyRemoteTicket(s, t, { audience: a, now: at });
    expect(await check(ticket, secret, audience, now + 61_000)).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(await check(ticket, secret, "wss://other.example.org/")).toEqual({
      ok: false,
      reason: "audience",
    });
    expect(await check(ticket, new Uint8Array(32).fill(8))).toEqual({
      ok: false,
      reason: "signature",
    });
    const [v, payload, mac] = ticket.split(".") as [string, string, string];
    const forged = btoa(JSON.stringify({ exp: now / 1000 + 10_000, aud: audience }))
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    expect(await check(`${v}.${forged}.${mac}`)).toEqual({ ok: false, reason: "signature" });
    expect(await check(`${v}.${payload}`)).toEqual({ ok: false, reason: "malformed" });
    expect(await check(`v2.${payload}.${mac}`)).toEqual({ ok: false, reason: "malformed" });
    expect(await check("")).toEqual({ ok: false, reason: "malformed" });
    expect(await check(`${v}.${payload}.!!!`)).toEqual({ ok: false, reason: "malformed" });
  });

  it("is refused with a key under 16 bytes, even for a ticket made with that key", async () => {
    const short = new Uint8Array(2);
    const key = await crypto.subtle.importKey(
      "raw",
      short,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const body = `v1.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60, aud: audience })).replaceAll("=", "")}`;
    const mac = new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
    );
    const forged = `${body}.${btoa(String.fromCharCode(...mac))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "")}`;
    expect((await verifyRemoteTicket(short, forged, { audience })).ok).toBe(false);
  });

  it("must not live longer than five minutes, signed or checked", async () => {
    await expect(
      signRemoteTicket(secret, { ttlSeconds: MAX_TICKET_SECONDS + 1, audience }),
    ).rejects.toThrow(RangeError);
    await expect(signRemoteTicket(secret, { ttlSeconds: 0, audience })).rejects.toThrow(RangeError);
    await expect(signRemoteTicket(new Uint8Array(4), { ttlSeconds: 5, audience })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("remote.json", () => {
  const entry = { command: ["node", "x", "{engine}"], closure: [] };

  it("hashes an entry by its content, whatever the key order", async () => {
    expect(canonicalJson({ b: [1, { d: 1, c: 2 }], a: undefined })).toBe('{"b":[1,{"c":2,"d":1}]}');
    expect(await workerBuild({ closure: [], command: ["node", "x", "{engine}"] })).toBe(
      await workerBuild(entry),
    );
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  const manifest = async (build?: string) => ({
    id: "toy",
    workers: [{ id: "w", remote: { build: build ?? (await workerBuild(entry)) } }, { id: "h" }],
  });
  const spec = (workers: RemoteSpec["workers"], over: Partial<RemoteSpec> = {}): RemoteSpec => ({
    remote: 1,
    id: "toy",
    build: hash,
    workers,
    ...over,
  });

  it("is checked against the manifest: id, build, entries and their hashes", async () => {
    expect(is(remoteSpecSchema, spec({ w: entry }))).toBe(true);
    expect(await checkRemoteSpec(await manifest(), hash, spec({ w: entry }))).toEqual([]);
    expect(await checkRemoteSpec(await manifest(), hash, spec({ w: entry, h: entry }))).toEqual([]);
    expect(await checkRemoteSpec(await manifest(), "b".repeat(64), spec({ w: entry }))).toEqual([
      "remote.json's build is not the sha256 of manifest.json",
    ]);
    expect(
      await checkRemoteSpec(await manifest(), hash, spec({ w: entry }, { id: "other" })),
    ).toEqual(["remote.json is for other, not toy"]);
    expect(await checkRemoteSpec(await manifest(), hash, spec({}))).toEqual([
      "worker w: remote.json has no entry",
    ]);
    expect(await checkRemoteSpec(await manifest(), hash, spec({ w: entry, z: entry }))).toEqual([
      "remote.json has a worker z that the manifest lacks",
    ]);
    expect(
      await checkRemoteSpec(await manifest(), hash, spec({ w: { ...entry, closure: ["/x"] } })),
    ).toEqual(["worker w: remote.build differs from the sha256 of its entry"]);
  });

  it("takes only store paths in a closure and plain names and values in an environment", () => {
    const store = `/nix/store/${"a".repeat(32)}-tool-1.0`;
    const worker = (over: object) => is(remoteWorkerSchema, { ...entry, ...over });
    expect(worker({ closure: [store], env: { PATH_2: "x" } })).toBe(true);
    for (const closure of ["/", "/run/credentials", "/nix/store", `${store}/..`, `${store}\0`])
      expect(worker({ closure: [closure] })).toBe(false);
    expect(worker({ env: { A: "x\0y" } })).toBe(false);
    expect(worker({ env: { "A=B": "x" } })).toBe(false);
    expect(worker({ command: ["node\0--share-net"] })).toBe(false);
  });

  it("holds an entry's hash apart from the file's own build", async () => {
    // Changing the spec's top-level build does not change a worker's hash.
    expect(await workerBuild(entry)).toBe(await workerBuild(entry));
    const a = spec({ w: entry }, { build: "a".repeat(64) });
    const b = spec({ w: entry }, { build: "b".repeat(64) });
    expect(await workerBuild(a.workers["w"] as typeof entry)).toBe(
      await workerBuild(b.workers["w"] as typeof entry),
    );
  });
});
