// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { validateItems } from "../protocol/items.ts";
import { itemsToText } from "../protocol/items-text.ts";
import { type Item, type Trace, TRACE_KIND } from "../protocol/outputs.ts";
import { markForeign } from "./foreign-items.ts";
import { type ItemsDetail, type OutputSnapshot, toStorable, validateSnapshot } from "./snapshot.ts";

const KIND = "application/vnd.playground.";

const snapshot = (): OutputSnapshot => ({
  snapshot: 1,
  output: "run",
  language: "ocaml",
  items: [{ kind: "text/plain", data: "1\n" }],
  status: "ok",
  code: "print 1",
  firstLine: 2,
  documentHash: "abc",
  foreign: true,
});

describe("validateSnapshot", () => {
  it("accepts a snapshot and hands it back", () => {
    const result = validateSnapshot(snapshot());
    expect(result).toEqual({ ok: true, snapshot: snapshot(), errors: [] });
  });

  it("round-trips JSON, which is how a host stores it", () => {
    const stored = JSON.parse(JSON.stringify(snapshot())) as unknown;
    expect(validateSnapshot(stored).ok).toBe(true);
  });

  it("refuses a wrong envelope, naming the path", () => {
    const bad = validateSnapshot({ ...snapshot(), status: "done", firstLine: -1 });
    expect(bad.ok).toBe(false);
    expect(bad.snapshot).toBeUndefined();
    expect(bad.errors.map((e) => e.path)).toEqual(expect.arrayContaining(["status", "firstLine"]));
    expect(validateSnapshot({ ...snapshot(), snapshot: 2 }).ok).toBe(false);
    expect(validateSnapshot(null).ok).toBe(false);
    expect(validateSnapshot({ ...snapshot(), items: "no" }).ok).toBe(false);
  });

  it("drops an invalid item, says which, and keeps the rest", () => {
    const bad = validateSnapshot({
      ...snapshot(),
      items: [
        { kind: "text/plain", data: "a" },
        { kind: `${KIND}table+json`, data: { columns: 1 } },
        { nonsense: true },
      ],
    });
    expect(bad.ok).toBe(false);
    expect(bad.snapshot?.items).toEqual([{ kind: "text/plain", data: "a" }]);
    expect(bad.errors.map((e) => e.path)).toEqual(["items[1]", "items[2]"]);
  });

  it("does not keep what a snapshot does not hold", () => {
    const result = validateSnapshot({ ...snapshot(), run: { id: "r" }, final: true, extra: 1 });
    expect(result.ok && Object.keys(result.snapshot).sort()).toEqual([
      "code",
      "documentHash",
      "firstLine",
      "foreign",
      "items",
      "language",
      "output",
      "snapshot",
      "status",
    ]);
  });
});

describe("toStorable", () => {
  it("is the snapshot without the run, its time and the final flag", () => {
    const detail: ItemsDetail = {
      ...snapshot(),
      ms: 12,
      run: { id: "r1", by: "reader", trigger: "run" },
      final: true,
    };
    expect(toStorable(detail)).toEqual(snapshot());
  });

  it("says `foreign` where only its items do, also those of a trace's steps and of a trace built around them", () => {
    const step: Item = { kind: "text/plain", data: "x" };
    const trace: Item = { kind: TRACE_KIND, data: { steps: [{ items: [step] }] } };
    const [marked, markedTrace] = markForeign([step, trace]) as [Item, Item];
    const inStep = (markedTrace.data as Trace).steps.flatMap((s) => s.items) as Item[];
    const { foreign: _, ...bare } = snapshot();
    expect(toStorable({ ...bare, items: [step] })).not.toHaveProperty("foreign");
    const built: Item = { kind: TRACE_KIND, data: { steps: [{ items: inStep }] } };
    for (const items of [[step, { ...marked }], inStep, [built]]) {
      expect(toStorable({ ...bare, items }).foreign).toBe(true);
      expect(validateSnapshot({ ...bare, items }).snapshot?.foreign).toBe(true);
    }
  });
});

describe("validateItems", () => {
  it("separates valid items from invalid ones", () => {
    const result = validateItems([{ kind: "text/plain", data: "x" }, 7]);
    expect(result.ok).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.errors[0]?.path).toBe("items[1]");
    expect(validateItems("x").ok).toBe(false);
  });
});

describe("itemsToText (docs/protocol.md §5.3)", () => {
  const range = { start: { line: 1, character: 2 }, end: { line: 1, character: 4 } };
  it("prints each kind in its documented form", () => {
    expect(
      itemsToText([
        { kind: "text/plain", data: "plain\n" },
        { kind: "text/x-ansi", data: { stream: "stdout", text: "\u001b[31mred\u001b[0m\n" } },
        { kind: `${KIND}code+json`, data: { language: "ocaml", text: "let x = 1" } },
        {
          kind: `${KIND}table+json`,
          data: {
            columns: ["a", "b"],
            rows: [
              [1, null],
              ["x", true],
            ],
          },
        },
        {
          kind: `${KIND}tree+json`,
          data: {
            label: "root",
            children: [{ label: "l", children: [{ label: "ll" }] }, { label: "r" }],
          },
        },
        {
          kind: `${KIND}graph+json`,
          data: {
            nodes: [
              { id: "a", label: "A" },
              { id: "b", label: "B" },
              { id: "c", label: "C" },
              { id: "d", label: "D\n  body" },
            ],
            edges: [
              { from: "a", to: "b", label: "step" },
              { from: "d", to: "d", label: "in\ntwo" },
            ],
          },
        },
        {
          kind: `${KIND}verdicts+json`,
          data: [
            { name: "one", ok: true },
            { name: "two", ok: false, message: "got 3" },
          ],
        },
        {
          kind: `${KIND}diagnostics+json`,
          data: [
            { range, severity: 2, message: "unused" },
            { range, message: "bad" },
          ],
        },
        { kind: "image/svg+xml", data: "<svg/>" },
        { kind: "image/png", data: { base64: "iVBORw0KGgo=", alt: "a rising line" } },
        { kind: `${KIND}file+json`, data: { name: "a.csv", base64: "" } },
        { kind: "application/mathml+xml", data: { mathml: "<math/>", alt: "x squared" } },
        {
          kind: "application/vnd.playground.trace+json",
          data: {
            steps: [{ title: "start", items: [{ kind: "text/plain", data: "a\n" }] }],
            more: true,
          },
        },
      ]),
    ).toBe(
      [
        "plain",
        "red",
        "let x = 1",
        "a\tb",
        "1\t",
        "x\ttrue",
        "root",
        "  l",
        "    ll",
        "  r",
        "A -> B step",
        "D -> D in two",
        "C",
        "D",
        "  body",
        "ok one",
        "FAIL two: got 3",
        "2:3 warning: unused",
        "2:3 error: bad",
        "x squared",
        "Step 1 of 1: start",
        "a",
        "The run has more steps than these.",
        "",
      ].join("\n"),
    );
  });

  it("applies replace and clear first", () => {
    expect(
      itemsToText([
        { kind: "text/plain", data: "a\n", id: "p" },
        { kind: "text/plain", data: "b\n" },
        { kind: "text/plain", data: "A\n", id: "p", op: "replace" },
        { kind: "text/plain", data: "", id: "gone" },
        { kind: "text/plain", data: null, id: "gone", op: "clear" },
      ]),
    ).toBe("A\nb\n");
  });
});
