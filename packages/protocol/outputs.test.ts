// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { checkItem, checkRunInputs, defaultTimeout, outputDecl, produceParams } from "./outputs.ts";
import { is } from "./schema.ts";

const ok = (v: unknown) => typeof checkItem(v) !== "string";

describe("items", () => {
  it("accepts each known kind with its data", () => {
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
    expect(ok({ kind: "text/plain", data: "hello" })).toBe(true);
    expect(
      ok({ kind: "text/x-ansi", data: { stream: "stderr", text: "\u001b[31mno\u001b[0m" } }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.code+json",
        data: { language: "ocaml", text: "let x = 1", mappings: [{ from: range, to: range }] },
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.tree+json",
        data: {
          label: "app",
          children: [
            { label: "x", range },
            { label: "y", children: [] },
          ],
        },
        actions: [{ id: "apply", title: "Apply ⊸R", args: { rule: "lolli-r" } }],
        ref: "proof-1",
        id: "proof",
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.graph+json",
        data: {
          nodes: [{ id: "a", label: "a" }],
          edges: [{ from: "a", to: "a" }],
          layout: "layered",
        },
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.table+json",
        data: {
          columns: ["A", "¬A"],
          rows: [
            [true, false],
            [null, 1],
          ],
        },
      }),
    ).toBe(true);
    expect(
      ok({
        kind: "application/vnd.playground.verdicts+json",
        data: [{ name: "Reverses a list", ok: false, message: "got [1]" }],
      }),
    ).toBe(true);
    expect(ok({ kind: "application/vnd.prover.countermodel+json", data: { worlds: 3 } })).toBe(
      true,
    );
  });

  it("refuses data that does not fit its kind, and unknown kinds", () => {
    expect(ok({ kind: "text/plain", data: 3 })).toBe(false);
    expect(ok({ kind: "text/x-ansi", data: { stream: "stdin", text: "" } })).toBe(false);
    expect(
      ok({ kind: "application/vnd.playground.tree+json", data: { label: "a", children: [1] } }),
    ).toBe(false);
    expect(ok({ kind: "text/rtf", data: "" })).toBe(false);
    expect(ok({ kind: "application/x-evil", data: "" })).toBe(false);
  });

  it("lets a clear carry no data of its kind", () => {
    expect(ok({ kind: "text/plain", op: "clear", id: "progress", data: null })).toBe(true);
  });

  it("times a run out after 5 s and a change after 2 s, unless declared", () => {
    const o = { id: "run", title: "Run", triggers: ["run" as const], kinds: [] };
    expect(defaultTimeout(o, "run")).toBe(5000);
    expect(defaultTimeout(o, "change")).toBe(2000);
    expect(defaultTimeout({ ...o, timeoutMs: 100 }, "run")).toBe(100);
  });

  it("refuses a tree nested past the validator's stack instead of throwing", () => {
    let data: object = { label: "leaf" };
    for (let i = 0; i < 200_000; i++) data = { label: "n", children: [data] };
    const result = checkItem({ kind: "application/vnd.playground.tree+json", data });
    expect(result).toBe("data: nested too deeply");
  });
});

describe("produce params", () => {
  const base = { output: "run", textDocument: { uri: "playground:///a.ml" }, trigger: "run" };

  it("takes a firstLine that is a line number, and refuses others (D62)", () => {
    expect(is(produceParams, base)).toBe(true);
    expect(is(produceParams, { ...base, firstLine: 0 })).toBe(true);
    expect(is(produceParams, { ...base, firstLine: 12 })).toBe(true);
    expect(is(produceParams, { ...base, firstLine: -1 })).toBe(false);
    expect(is(produceParams, { ...base, firstLine: 1.5 })).toBe(false);
    expect(is(produceParams, { ...base, firstLine: "3" })).toBe(false);
  });
});

describe("a session (D145)", () => {
  const decl = { id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] };

  it("is declared by an output, named by a run, and sent only to an output that keeps one", () => {
    expect(is(outputDecl, { ...decl, session: true })).toBe(true);
    expect(is(outputDecl, { ...decl, session: "yes" })).toBe(false);
    const run = { output: "run", textDocument: { uri: "playground:///a" }, trigger: "run" };
    for (const name of ["nb", "nb:foreign", "A1.b-c_d", "x".repeat(80)])
      expect(is(produceParams, { ...run, session: name }), name).toBe(true);
    for (const name of ["", ":nb", "-nb", "nb foreign", "x".repeat(81)])
      expect(is(produceParams, { ...run, session: name }), name).toBe(false);
    expect(
      is(produceParams, { ...run, context: [{ name: "run", text: "x", role: "document" }] }),
    ).toBe(true);
    expect(checkRunInputs({ ...decl, session: true } as never, { session: "nb" })).toBeUndefined();
    expect(checkRunInputs(decl as never, { session: "nb" })).toMatch(/keeps no session/);
  });
});
