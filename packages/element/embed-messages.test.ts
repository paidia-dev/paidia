import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dropper,
  EMBED_EVENTS,
  EMBED_MESSAGES,
  type EmbedType,
  fragmentOf,
  isAnswer,
  MAX_CODE,
  readFragment,
  readMessage,
} from "./embed-messages.ts";

/** One good message of each type, and the shapes each must refuse. */
const CASES: Record<EmbedType, { good: object[]; wrong: object[] }> = {
  ready: {
    // Any version reads: the client names a mismatch.
    good: [
      { type: "ready", id: 0, version: 1 },
      { type: "ready", id: 0, version: 2 },
    ],
    wrong: [
      { type: "ready", id: 0 },
      { type: "ready", id: 0, version: 0 },
      { type: "ready", id: 1, version: 1 },
      { type: "ready", id: 0, version: 1, remote: "x" },
    ],
  },
  run: {
    good: [
      { type: "run", id: 1 },
      { type: "run", id: 1, output: "check" },
      { type: "run", id: 1, output: ["run", "check"] },
    ],
    wrong: [
      { type: "run", id: 1, output: "Run!" },
      { type: "run", id: 1, output: Array(65).fill("run") },
      { type: "run", id: -1 },
      { type: "run", id: 1.5 },
      { type: "run", id: "1" },
      { type: "run", id: 1, remote: "wss://evil.example/" },
      { type: "run", id: 1, by: "reader" },
    ],
  },
  setCode: {
    good: [
      { type: "setCode", id: 2, code: "" },
      { type: "setCode", id: 2, code: "x".repeat(MAX_CODE) },
    ],
    wrong: [
      { type: "setCode", id: 2 },
      { type: "setCode", id: 2, code: 1 },
      { type: "setCode", id: 2, code: "x".repeat(MAX_CODE + 1) },
      { type: "setCode", id: 2, code: "x", provenance: "site" },
    ],
  },
  getCode: {
    good: [{ type: "getCode", id: 3 }],
    wrong: [{ type: "getCode" }, { type: "getCode", id: 3, base: "https://evil.example/" }],
  },
  event: {
    good: [
      { type: "event", id: 4, name: "input", detail: { value: "x" } },
      { type: "event", id: 5, name: "output", detail: { output: "run", status: "ok" } },
      { type: "event", id: 6, name: "resize", detail: { height: 120 } },
    ],
    wrong: [
      { type: "event", id: 4, name: "input", detail: { value: 1 } },
      { type: "event", id: 4, name: "input", detail: { value: "x", by: "reader" } },
      { type: "event", id: 4, name: "change", detail: { value: "x" } },
      { type: "event", id: 4, name: "output", detail: { value: "x", by: "reader" } },
      { type: "event", id: 4, name: "output", detail: { output: "Run!", status: "ok" } },
      { type: "event", id: 4, name: "resize", detail: { height: 0 } },
      { type: "event", id: 4, name: "resize", detail: { height: "100vh" } },
      { type: "event", id: 4, name: "resize", detail: { height: 9, width: 9 } },
      { type: "event", id: 4, name: "click", detail: {} },
      { type: "event", id: 4, name: "input" },
    ],
  },
  result: {
    good: [
      { type: "result", id: 1, value: null },
      { type: "result", id: 1, value: { outputs: {} } },
    ],
    wrong: [
      { type: "result", id: 1 },
      { type: "result", value: null },
    ],
  },
  error: {
    good: [{ type: "error", id: 1, code: "foreign-code", message: "press Run first" }],
    wrong: [
      { type: "error", id: 1, code: "", message: "m" },
      { type: "error", id: 1, code: "c".repeat(65), message: "m" },
      { type: "error", id: 1, code: "c" },
      { type: "error", id: 1, code: "c", message: "m", stack: "s" },
    ],
  },
};

describe("the framed embed's messages (D101)", () => {
  it("is one frozen table, a row per type of the closed set, each from one side", () => {
    expect(Object.keys(EMBED_MESSAGES).sort()).toEqual(
      ["error", "event", "getCode", "ready", "result", "run", "setCode"].sort(),
    );
    expect(Object.isFrozen(EMBED_MESSAGES)).toBe(true);
    expect(Object.isFrozen(EMBED_MESSAGES.run)).toBe(true);
    expect(Object.isFrozen(EMBED_EVENTS)).toBe(true);
    expect(() => {
      (EMBED_MESSAGES as Record<string, unknown>)["configure"] = { from: "parent" };
    }).toThrow(TypeError);
  });

  for (const [type, { good, wrong }] of Object.entries(CASES)) {
    const row = EMBED_MESSAGES[type as EmbedType];
    const other = row.from === "page" ? "parent" : "page";
    it(`reads ${type} from the ${row.from} only, and refuses each wrong shape`, () => {
      for (const message of good) {
        expect(readMessage(row.from, message), JSON.stringify(message)).toEqual({
          ok: true,
          message,
        });
        expect(readMessage(other, message)).toEqual({
          ok: false,
          reason: `a message of type ${type} from the wrong side`,
        });
      }
      for (const message of wrong)
        expect(readMessage(row.from, message), JSON.stringify(message)).toEqual({
          ok: false,
          reason: `a message of type ${type} of the wrong shape`,
        });
    });
  }

  it("refuses a message of no known type, an inherited type, and what is no object", () => {
    const unknown = { ok: false, reason: "a message of no known type" };
    for (const data of [
      { type: "configure", id: 1 },
      { type: "toString", id: 1 },
      { type: "__proto__", id: 1 },
      Object.create({ type: "run", id: 1 }),
      { id: 1 },
      null,
      "run",
      [{ type: "run", id: 1 }],
    ])
      expect(readMessage("parent", data)).toEqual(unknown);
  });

  it("checks each call's answer by its row", () => {
    expect(isAnswer("getCode", "x")).toBe(true);
    expect(isAnswer("getCode", 1)).toBe(false);
    expect(isAnswer("setCode", null)).toBe(true);
    expect(isAnswer("setCode", "")).toBe(false);
    expect(
      isAnswer("run", {
        outputs: { run: { status: "failed", error: { code: "foreign-code", message: "m" } } },
      }),
    ).toBe(true);
    expect(isAnswer("run", { outputs: { run: { status: "won" } } })).toBe(false);
    expect(isAnswer("run", { outputs: {}, items: [] })).toBe(false);
  });

  it("writes the fragment and reads it back; leaves out a key it does not know, and names a known one that is wrong", () => {
    const value = {
      language: "c++",
      code: "a & b = c#\n",
      lang: "de-CH",
      editor: "plain",
      toolbar: "run copy",
      "color-scheme": "dark",
    } as const;
    expect(readFragment(fragmentOf(value))).toEqual({ ok: true, value, unknown: [] });
    expect(fragmentOf({ language: "echo" })).toBe("#language=echo");
    // None configures the page, and none keeps the address from being read.
    const others = "remote=wss://evil.example/&base=x&sandbox=%7B%7D&zzz=1&zzz=2&__proto__=x";
    const read = readFragment(`#language=echo&${others}`);
    expect(read).toEqual({
      ok: true,
      value: { language: "echo" },
      unknown: ["remote", "base", "sandbox", "zzz", "__proto__"],
    });
    expect(read.ok && Object.keys(read.value)).toEqual(["language"]);
    for (const [hash, key, problem] of [
      ["", "language", "missing"],
      ["#code=x", "language", "missing"],
      ["#language=echo&language=other", "language", "twice"],
      ["#language=", "language", "value"],
      ["#language=a%20b", "language", "value"],
      ["#language=echo&lang=x", "lang", "value"],
      ["#language=echo&editor=huge", "editor", "value"],
      ["#language=echo&toolbar=", "toolbar", "value"],
      ["#language=echo&toolbar=run,stop", "toolbar", "value"],
      ["#language=echo&color-scheme=dark;}", "color-scheme", "value"],
    ])
      expect(readFragment(hash as string), hash).toEqual({ ok: false, key, problem });
  });
});

describe("dropper", () => {
  afterEach(() => vi.restoreAllMocks());

  it("warns once per reason", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const drop = dropper("side");
    drop("a");
    drop("a");
    drop("b");
    expect(warn.mock.calls).toEqual([["side: dropped a"], ["side: dropped b"]]);
  });
});
