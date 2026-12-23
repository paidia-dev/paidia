// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  array,
  formatIssues,
  is,
  lazy,
  literal,
  map,
  number,
  object,
  oneOf,
  optional,
  refine,
  type Schema,
  string,
  tuple,
  union,
  validate,
} from "./schema.ts";
import { json } from "./schema-json.ts";

describe("schema", () => {
  const point = object({ x: number(), y: optional(number()) });

  it("accepts what fits, keeping the value as is", () => {
    const value = { x: 1, extra: true };
    const result = validate(point, value);
    expect(result).toEqual({ ok: true, value });
    if (result.ok) expect(result.value).toBe(value);
  });

  it("names the path of what does not fit", () => {
    const result = validate(object({ p: array(point) }), { p: [{ x: 1 }, { x: "2" }] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.path).toBe("p[1].x");
  });

  it("names what it got with its article", () => {
    const got = (schema: Schema<unknown>, value: unknown) => {
      const r = validate(schema, value);
      return r.ok ? "" : formatIssues(r.issues);
    };
    expect(got(string(), {})).toBe("(root): expected a string, got an object");
    expect(got(string(), undefined)).toBe("(root): expected a string, got undefined");
    expect(got(string(), null)).toBe("(root): expected a string, got null");
    expect(got(string(), [])).toBe("(root): expected a string, got an array");
    expect(got(object({}), 1)).toBe("(root): expected an object, got a number");
  });

  it("refuses a missing key, and an unknown one only when strict", () => {
    expect(is(point, {})).toBe(false);
    expect(is(object({ x: number() }, { strict: true }), { x: 1, y: 2 })).toBe(false);
    expect(is(object({ x: number() }), { x: 1, y: 2 })).toBe(true);
  });

  it("refuses objects that are not plain, and non-finite numbers", () => {
    expect(is(object({}), new Date())).toBe(false);
    expect(is(object({}), [])).toBe(false);
    expect(is(number(), Number.NaN)).toBe(false);
    expect(is(number(), Number.POSITIVE_INFINITY)).toBe(false);
    expect(is(number({ integer: true }), 1.5)).toBe(false);
  });

  it("checks strings, literals, enums, tuples and unions", () => {
    expect(is(string({ pattern: /^a+$/ }), "aaa")).toBe(true);
    expect(is(string({ pattern: /^a+$/ }), "ab")).toBe(false);
    expect(is(string({ maxLength: 2 }), "abc")).toBe(false);
    expect(() => string({ pattern: /a/g })).toThrow(TypeError);
    expect(() => string({ pattern: /a/y })).toThrow(/g or y flag/);
    expect(is(literal("2.0"), "2.0")).toBe(true);
    expect(is(oneOf(["a", "b"] as const), "c")).toBe(false);
    expect(is(tuple([string(), number()]), ["a", 1])).toBe(true);
    expect(is(tuple([string(), number()]), ["a", 1, 2])).toBe(false);
    expect(is(union([string(), number()]), true)).toBe(false);
  });

  it("refines, and recurses through lazy", () => {
    const even = refine(number({ integer: true }), (n) => (n % 2 === 0 ? undefined : "odd"));
    expect(validate(even, 3)).toEqual({ ok: false, issues: [{ path: "", message: "odd" }] });
    type T = { children?: T[] };
    const t: Schema<T> = lazy("T", () => object({ children: optional(array(t)) }));
    expect(is(t, { children: [{ children: [{}] }] })).toBe(true);
    expect(is(t, { children: [{ children: [1] }] })).toBe(false);
  });

  it("maps what passes, and only that", () => {
    const value = { x: 2 };
    const seen: unknown[] = [];
    const doubled = map(point, (p) => {
      seen.push(p);
      return p.x * 2;
    });
    expect(doubled.read(value)).toEqual({ ok: true, value: 4 });
    expect(seen[0]).toBe(value);
    expect(doubled.read({ x: "2" })).toEqual(validate(point, { x: "2" }));
    expect(seen).toHaveLength(1);
    expect(doubled.schema).toBe(point);
  });

  it("writes JSON Schema", () => {
    expect(json(point)).toEqual({
      type: "object",
      properties: { x: { type: "number" }, y: { type: "number" } },
      required: ["x"],
    });
  });

  it("never throws on any JSON value", async () => {
    const schema = object({ a: array(union([string(), point])), b: optional(literal(1)) });
    await fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        validate(schema, value);
      }),
    );
  });
});
