// SPDX-License-Identifier: MIT OR Apache-2.0
import * as fc from "fast-check";
import { build, type Rolldown } from "vite";
import { describe, expect, it } from "vitest";
import {
  array,
  boolean,
  formatIssues,
  MAX_ISSUES,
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
    expect(got(object({}), new Date())).toBe(
      "(root): expected an object, got an object of a class",
    );
  });

  it("says of a union where the alternative nearest to the value does not fit", () => {
    const place = object({ uri: string(), line: optional(union([number(), literal(null)])) });
    const edit = union([
      object({ text: string(), range: place }),
      object({ text: string(), insert: place, replace: place }),
    ]);
    const answer = union([literal(null), place, array(union([place, edit]))]);
    const said = (value: unknown) => {
      const read = validate(answer, value);
      return read.ok ? [] : read.issues.map(({ path, message }) => `${path}: ${message}`);
    };
    // In a list, the entry and its member; of two forms, the one whose members were there.
    expect(said([{ uri: "a" }, { uri: "b", line: "1" }])).toEqual([
      "[1].line: fits none of 2 alternatives: expected a finite number, got a string; expected null",
    ]);
    expect(said([{ text: "", insert: { uri: "a" }, replace: { uri: 1 } }])).toEqual([
      "[0].replace.uri: expected a string, got a number",
    ]);
    expect(said({ line: 1 })).toEqual(["uri: missing"]);
    // A member that is there and wrong says which form was meant; one that is missing does not.
    const action = union([
      object({ title: string(), command: string() }),
      object({ title: string(), kind: optional(string()), preferred: optional(boolean()) }),
    ]);
    const faults = (schema: Schema<unknown>, value: unknown) => {
      const read = validate(schema, value);
      return read.ok ? "" : formatIssues(read.issues);
    };
    expect(faults(action, { title: "Fix", kind: null })).toBe("kind: expected a string, got null");
    expect(faults(action, { title: "Fix", kind: null, preferred: null })).toBe(
      "kind: expected a string, got null\npreferred: expected a boolean, got null",
    );
    // Of two forms that lack as many, the one that goes further into the value, then the one with fewer issues.
    const told = union([
      object({ title: string(), command: string() }),
      object({ title: string(), command: object({ name: string() }) }),
    ]);
    expect(faults(told, { title: "Fix", command: {} })).toBe("command.name: missing");
    expect(faults(action, { command: "fix", kind: null })).toBe("title: missing");
    // No alternative takes a string at all.
    expect(said("a")).toEqual([
      ": fits none of 3 alternatives: expected null; expected an object, got a string; expected an array, got a string",
    ]);
    // What every alternative says is said once, and literals are one list.
    expect(faults(union([place, object({ text: string() })]), null)).toBe(
      "(root): expected an object, got null",
    );
    expect(faults(union([literal(1), literal("b"), literal(null)]), 9)).toBe(
      '(root): expected one of 1, "b", null',
    );
    // Every entry of a long list is wrong: the check ends early, and the message names the first.
    const many = validate(
      answer,
      Array.from({ length: 200_000 }, () => ({})),
    );
    expect(many.ok ? [] : many.issues).toHaveLength(MAX_ISSUES);
    expect(many.ok ? "" : formatIssues(many.issues, 2)).toBe(
      "[0].uri: missing\n[1].uri: missing\nand at least 98 more",
    );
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

it("a bundler leaves out the schemas that a page does not use", async () => {
  const entry = "\0page";
  const index = JSON.stringify(`${import.meta.dirname}/index.ts`);
  const built = (await build({
    configFile: false,
    logLevel: "silent",
    plugins: [
      {
        name: "page",
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry ? `import { isRequest } from ${index}; console.log(isRequest);` : null,
      },
    ],
    build: {
      write: false,
      minify: false,
      rolldownOptions: { input: entry, treeshake: { moduleSideEffects: false } },
    },
  })) as Rolldown.RolldownOutput;
  const made = built.output[0].code.matchAll(
    /^(?:var (\w+) = )?(?:\/\* @__PURE__ \*\/ )?(?:object|string|union|refine)\(/gm,
  );
  expect([...made].map(([, name]) => name)).toEqual(["requestId", "requestSchema"]);
});
