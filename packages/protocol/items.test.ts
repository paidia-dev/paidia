// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { parseAnsi } from "./ansi.ts";
import { applyItems, releasedRefs } from "./items.ts";
import { itemsToText } from "./items-text.ts";
import type { Item } from "./outputs.ts";

const print = (text: string, more: Record<string, unknown> = {}, stream = "stdout") =>
  ({ kind: "text/x-ansi", data: { stream, text }, ...more }) as Item;

describe("items", () => {
  it("appends, replaces by id, and clears by id", () => {
    const a = { kind: "text/plain", data: "a", id: "p" };
    const b = { kind: "text/plain", data: "b" };
    const shown = applyItems([], [a, b, { kind: "text/plain", data: "A", id: "p", op: "replace" }]);
    expect(shown.map((i) => i.data)).toEqual(["A", "b"]);
    expect(applyItems(shown, [{ kind: "text/plain", data: null, id: "p", op: "clear" }])).toEqual([
      b,
    ]);
    // A replace of an id not shown appends.
    expect(
      applyItems([], [{ kind: "text/plain", data: "x", id: "q", op: "replace" }]),
    ).toHaveLength(1);
  });

  it.each([
    ["lines", "a\n\nb\r\nc"],
    [
      "colours and a link",
      "\u001b[1;31mred\u001b[0m \u001b]8;;https://a.b\u001b\\x\u001b]8;;\u001b\\",
    ],
    ["characters of several units", "e\u0301 \u{1F468}\u200d\u{1F469} \u{1F600}"],
  ])("reads %s printed in pieces as if sent at once, wherever they are cut", (_, text) => {
    const whole = [print(text)];
    for (let cut = 0; cut <= text.length; cut++) {
      // Each piece in a message of its own, as the wire carries it.
      const pieces = [text.slice(0, cut), text.slice(cut)].map(
        (piece) => JSON.parse(JSON.stringify(print(piece, { op: "append" }))) as Item,
      );
      const shown = pieces.reduce<Item[]>((before, piece) => applyItems(before, [piece]), []);
      expect(shown.map(({ kind, data }) => ({ kind, data }))).toEqual(whole);
      expect(applyItems([], pieces)).toEqual(shown);
      expect(itemsToText(pieces)).toBe(itemsToText(whole));
    }
  });

  const source = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  it.each<[string, Item, Item]>([
    ["another stream", print("a"), print("b", {}, "stderr")],
    ["an id", print("a", { id: "p" }), print("b")],
    ["an id on the later one", print("a"), print("b", { id: "p" })],
    ["a ref", print("a", { ref: "r" }), print("b")],
    ["a source", print("a", { source }), print("b", { source })],
    ["actions, none among them", print("a", { actions: [] }), print("b")],
    ["tags", print("a"), print("b", { tags: [] })],
    ["a member of a later version", print("a"), print("b", { constructor: 1 })],
    ["a replace", print("a"), print("b", { op: "replace" })],
    ["text of no stream", { kind: "text/plain", data: "a" }, { kind: "text/plain", data: "b" }],
    ["another kind", print("a"), { kind: "text/plain", data: "b" }],
  ])("keeps two texts apart: %s", (_, a, b) => {
    expect(applyItems([], [a, b])).toEqual([a, b]);
  });

  it("joins what stood on both sides of an item that goes", () => {
    const step = { kind: "text/plain", data: "50 %", id: "p" };
    const shown = applyItems([], [print("a"), step, print("b")]);
    expect(shown).toEqual([print("a"), step, print("b")]);
    const after = applyItems(shown, [{ ...step, op: "clear" }]);
    expect(after).toEqual([print("ab")]);
    // A stored result reads as the live one.
    expect(applyItems([], after)).toEqual(after);
  });

  it("finds the refs no longer shown", () => {
    const before = [
      { kind: "text/plain", data: "", ref: "r1" },
      { kind: "text/plain", data: "", ref: "r2" },
    ];
    expect(releasedRefs(before, [before[1] as (typeof before)[number]])).toEqual(["r1"]);
  });
});

describe("ANSI", () => {
  it("turns SGR codes into classes and drops other escapes", () => {
    expect(parseAnsi("plain \u001b[1;31mbold red\u001b[0m \u001b[2Kafter")).toEqual([
      { text: "plain ", classes: "" },
      { text: "bold red", classes: "pg-ansi-fg-1 pg-ansi-bold" },
      { text: " after", classes: "" },
    ]);
  });

  it("knows bright colours, backgrounds and resets of one attribute", () => {
    expect(parseAnsi("\u001b[94mw\u001b[42mx\u001b[39my\u001b[49mz")).toEqual([
      { text: "w", classes: "pg-ansi-fg-12" },
      { text: "xy", classes: "pg-ansi-bg-2" },
      { text: "z", classes: "" },
    ]);
  });

  it("takes the nearest of the 16 for a 256-colour and a true-colour code, and skips OSC titles", () => {
    const classOf = (sgr: string) => parseAnsi(`\u001b]0;title\u0007\u001b[${sgr}mx`)[0]?.classes;
    const nearest = {
      "38;5;196;1": "pg-ansi-fg-9 pg-ansi-bold",
      "38;5;4": "pg-ansi-fg-4",
      "38;5;22": "pg-ansi-fg-2", // a dark green
      "38;5;208": "pg-ansi-fg-11", // orange
      "38;5;232": "pg-ansi-fg-0",
      "38;5;244": "pg-ansi-fg-7",
      "38;5;255": "pg-ansi-fg-15",
      "38;2;1;2;3": "pg-ansi-fg-0",
      "38;2;90;90;90": "pg-ansi-fg-8",
      "38:2::0:128:128": "pg-ansi-fg-6",
      "38:5:201": "pg-ansi-fg-13",
      "48;2;0;0;160": "pg-ansi-bg-4",
      "58;5;1": "", // the colour of an underline
      "38;7": "pg-ansi-inverse", // no form of a colour
    };
    expect(Object.fromEntries(Object.keys(nearest).map((sgr) => [sgr, classOf(sgr)]))).toEqual(
      nearest,
    );
  });

  it("keeps words on a colour readable, and both colours of a picture", () => {
    expect(parseAnsi("\u001b[31;44m▀\u001b[7m▀ no\u001b[49m!\u001b[0;7m?")).toEqual([
      { text: "▀", classes: "pg-ansi-fg-1 pg-ansi-bg-4" },
      { text: "▀ no!", classes: "pg-ansi-bg-1" },
      { text: "?", classes: "pg-ansi-inverse" },
    ]);
  });
});
