// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A small schema library: each schema validates untrusted data, gives its
 * TypeScript type by inference, and writes itself as JSON Schema (draft
 * 2020-12) for implementers in other languages.
 *
 * Why not zod or valibot (decided 2026-11-30, docs/plan.md D2): zod 4 probes
 * `new Function` to decide whether to compile its validators, which a page
 * under the stack's CSP reports as a violation; valibot would do, but the
 * subset needed here is ~200 lines, and one less package reaches every
 * page. Validation runs on the page (every message from a
 * frame, every output item) and in the frame (every message from the page).
 */

export type JsonSchema = { [key: string]: unknown };

export interface Issue {
  path: string;
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

export interface Schema<T> {
  readonly kind: string;
  /** Appends to `issues` what is wrong with `value` at `path`; true if nothing. */
  check(value: unknown, path: string, issues: Issue[]): boolean;
  json(): JsonSchema;
  /** Phantom: carries T for `Infer`. */
  readonly _type?: T;
}

export interface Optional<T> extends Schema<T> {
  readonly optional: true;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

const kindOf = (value: unknown): string =>
  value === null ? "null" : Array.isArray(value) ? "an array" : `a ${typeof value}`;

/** A schema, frozen: nothing changes what it accepts after it is made. */
function make<T>(
  kind: string,
  check: (value: unknown, path: string, issues: Issue[]) => boolean,
  json: () => JsonSchema,
): Schema<T> {
  return Object.freeze({ kind, check, json });
}

/** Validates `value`; the value is returned as is, typed, never copied. */
export function validate<T>(schema: Schema<T>, value: unknown): Result<T> {
  const issues: Issue[] = [];
  return schema.check(value, "", issues) ? { ok: true, value: value as T } : { ok: false, issues };
}

/** Whether `value` fits `schema`, as a type guard. */
export function is<T>(schema: Schema<T>, value: unknown): value is T {
  return schema.check(value, "", []);
}

/** The issues in one line each, for an error message. */
export function formatIssues(issues: Issue[]): string {
  return issues.map((i) => `${i.path || "(root)"}: ${i.message}`).join("\n");
}

export function string(
  options: { pattern?: RegExp; minLength?: number; maxLength?: number } = {},
): Schema<string> {
  return make(
    "string",
    (value, path, issues) => {
      if (typeof value !== "string") {
        issues.push({ path, message: `expected a string, got ${kindOf(value)}` });
        return false;
      }
      if (options.minLength !== undefined && value.length < options.minLength) {
        issues.push({ path, message: `shorter than ${options.minLength}` });
        return false;
      }
      if (options.maxLength !== undefined && value.length > options.maxLength) {
        issues.push({ path, message: `longer than ${options.maxLength}` });
        return false;
      }
      if (options.pattern && !options.pattern.test(value)) {
        issues.push({ path, message: `does not match ${options.pattern.source}` });
        return false;
      }
      return true;
    },
    () => ({
      type: "string",
      ...(options.pattern ? { pattern: options.pattern.source } : {}),
      ...(options.minLength !== undefined ? { minLength: options.minLength } : {}),
      ...(options.maxLength !== undefined ? { maxLength: options.maxLength } : {}),
    }),
  );
}

export function number(
  options: { integer?: boolean; minimum?: number; maximum?: number } = {},
): Schema<number> {
  return make(
    "number",
    (value, path, issues) => {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        issues.push({ path, message: `expected a finite number, got ${kindOf(value)}` });
        return false;
      }
      if (options.integer && !Number.isInteger(value)) {
        issues.push({ path, message: "expected an integer" });
        return false;
      }
      if (options.minimum !== undefined && value < options.minimum) {
        issues.push({ path, message: `less than ${options.minimum}` });
        return false;
      }
      if (options.maximum !== undefined && value > options.maximum) {
        issues.push({ path, message: `more than ${options.maximum}` });
        return false;
      }
      return true;
    },
    () => ({
      type: options.integer ? "integer" : "number",
      ...(options.minimum !== undefined ? { minimum: options.minimum } : {}),
      ...(options.maximum !== undefined ? { maximum: options.maximum } : {}),
    }),
  );
}

export function boolean(): Schema<boolean> {
  return make(
    "boolean",
    (value, path, issues) => {
      if (typeof value === "boolean") return true;
      issues.push({ path, message: `expected a boolean, got ${kindOf(value)}` });
      return false;
    },
    () => ({ type: "boolean" }),
  );
}

export function literal<const T extends string | number | boolean | null>(expected: T): Schema<T> {
  return make(
    "literal",
    (value, path, issues) => {
      if (value === expected) return true;
      issues.push({ path, message: `expected ${JSON.stringify(expected)}` });
      return false;
    },
    () => ({ const: expected }),
  );
}

export function oneOf<const T extends readonly string[]>(values: T): Schema<T[number]> {
  return make(
    "enum",
    (value, path, issues) => {
      if (typeof value === "string" && values.includes(value)) return true;
      issues.push({ path, message: `expected one of ${values.join(", ")}` });
      return false;
    },
    () => ({ enum: [...values] }),
  );
}

/** An instance of a class that structured clone carries, such as `Blob` or `MessagePort`. */
export function instance<T>(ctor: abstract new (...args: never[]) => T, name: string): Schema<T> {
  return make(
    "instance",
    (value, path, issues) => {
      if (value instanceof ctor) return true;
      issues.push({ path, message: `expected a ${name}, got ${kindOf(value)}` });
      return false;
    },
    () => ({ description: `a ${name} (not JSON: structured clone only)` }),
  );
}

/** Anything at all: its own kind decides later (an item's `data`). */
export function unknown(): Schema<unknown> {
  return make(
    "unknown",
    () => true,
    () => ({}),
  );
}

export function array<T>(item: Schema<T>, options: { maxItems?: number } = {}): Schema<T[]> {
  return make(
    "array",
    (value, path, issues) => {
      if (!Array.isArray(value)) {
        issues.push({ path, message: `expected an array, got ${kindOf(value)}` });
        return false;
      }
      if (options.maxItems !== undefined && value.length > options.maxItems) {
        issues.push({ path, message: `more than ${options.maxItems} items` });
        return false;
      }
      let ok = true;
      value.forEach((element, i) => {
        if (!item.check(element, `${path}[${i}]`, issues)) ok = false;
      });
      return ok;
    },
    () => ({
      type: "array",
      items: item.json(),
      ...(options.maxItems !== undefined ? { maxItems: options.maxItems } : {}),
    }),
  );
}

export function tuple<const T extends readonly Schema<unknown>[]>(
  items: T,
): Schema<{ [K in keyof T]: Infer<T[K]> }> {
  return make(
    "tuple",
    (value, path, issues) => {
      if (!Array.isArray(value) || value.length !== items.length) {
        issues.push({ path, message: `expected an array of ${items.length}` });
        return false;
      }
      let ok = true;
      items.forEach((schema, i) => {
        if (!schema.check(value[i], `${path}[${i}]`, issues)) ok = false;
      });
      return ok;
    },
    () => ({
      type: "array",
      prefixItems: items.map((s) => s.json()),
      minItems: items.length,
      maxItems: items.length,
    }),
  );
}

export function optional<T>(schema: Schema<T>): Optional<T> {
  return Object.freeze({ ...schema, optional: true });
}

type Shape = { readonly [key: string]: Schema<unknown> };
type OptionalKeys<S extends Shape> = {
  [K in keyof S]: S[K] extends Optional<unknown> ? K : never;
}[keyof S];
type RequiredKeys<S extends Shape> = Exclude<keyof S, OptionalKeys<S>>;
type Simplify<T> = { [K in keyof T]: T[K] } & {};
export type InferObject<S extends Shape> = Simplify<
  { [K in RequiredKeys<S>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }
>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/**
 * An object with these keys. `strict` refuses any other key: for messages
 * between page and frame, whose shapes are exact. Without it, other keys
 * are allowed and ignored, so that a newer package's additions do not break
 * an older host (manifests and items grow by adding optional fields).
 */
export function object<const S extends Shape>(
  shape: S,
  options: { strict?: boolean } = {},
): Schema<InferObject<S>> {
  return make(
    "object",
    (value, path, issues) => {
      if (!isPlainObject(value)) {
        issues.push({ path, message: `expected an object, got ${kindOf(value)}` });
        return false;
      }
      let ok = true;
      for (const [key, schema] of Object.entries(shape)) {
        const at = path ? `${path}.${key}` : key;
        if (!Object.hasOwn(value, key) || value[key] === undefined) {
          if (!Object.hasOwn(schema, "optional")) {
            issues.push({ path: at, message: "missing" });
            ok = false;
          }
          continue;
        }
        if (!schema.check(value[key], at, issues)) ok = false;
      }
      if (options.strict) {
        for (const key of Object.keys(value)) {
          if (!Object.hasOwn(shape, key)) {
            issues.push({ path: path ? `${path}.${key}` : key, message: "unexpected key" });
            ok = false;
          }
        }
      }
      return ok;
    },
    () => ({
      type: "object",
      properties: Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, s.json()])),
      required: Object.entries(shape)
        .filter(([, s]) => !Object.hasOwn(s, "optional"))
        .map(([k]) => k),
      ...(options.strict ? { additionalProperties: false } : {}),
    }),
  );
}

/** An object whose keys are free and whose values all fit `item`. */
export function record<T>(item: Schema<T>): Schema<Record<string, T>> {
  return make(
    "record",
    (value, path, issues) => {
      if (!isPlainObject(value)) {
        issues.push({ path, message: `expected an object, got ${kindOf(value)}` });
        return false;
      }
      let ok = true;
      for (const [key, element] of Object.entries(value)) {
        if (!item.check(element, path ? `${path}.${key}` : key, issues)) ok = false;
      }
      return ok;
    },
    () => ({ type: "object", additionalProperties: item.json() }),
  );
}

/** The first alternative that fits; the issues of all of them if none. */
export function union<const T extends readonly Schema<unknown>[]>(
  alternatives: T,
): Schema<Infer<T[number]>> {
  return make(
    "union",
    (value, path, issues) => {
      const all: Issue[] = [];
      for (const schema of alternatives) {
        const mine: Issue[] = [];
        if (schema.check(value, path, mine)) return true;
        all.push(...mine);
      }
      issues.push({
        path,
        message: `fits none of ${alternatives.length} alternatives: ${all.map((i) => i.message).join("; ")}`,
      });
      return false;
    },
    () => ({ anyOf: alternatives.map((s) => s.json()) }),
  );
}

/** A schema checked by a predicate besides its base; for cross-field rules. */
export function refine<T>(base: Schema<T>, predicate: (value: T) => string | undefined): Schema<T> {
  return make(
    base.kind,
    (value, path, issues) => {
      if (!base.check(value, path, issues)) return false;
      const problem = predicate(value as T);
      if (problem === undefined) return true;
      issues.push({ path, message: problem });
      return false;
    },
    base.json,
  );
}

/** A named schema: written once under `$defs` and referenced elsewhere. */
export function named<T>(name: string, schema: Schema<T>, description?: string): Schema<T> {
  return Object.freeze({
    ...schema,
    kind: `named:${name}`,
    json: () => ({ ...schema.json(), title: name, ...(description ? { description } : {}) }),
  });
}

/**
 * A recursive schema (a tree's children are trees). It writes itself as a
 * reference to `$defs/<name>`, which `document` fills in from `defs`.
 */
export function lazy<T>(name: string, thunk: () => Schema<T>): Schema<T> {
  return make(
    `lazy:${name}`,
    (value, path, issues) => thunk().check(value, path, issues),
    () => ({ $ref: `#/$defs/${name}` }),
  );
}

/** A complete JSON Schema document for `schema`, with the definitions `lazy` refers to. */
export function document(
  id: string,
  schema: Schema<unknown>,
  defs: Record<string, Schema<unknown>> = {},
): JsonSchema {
  const definitions = Object.entries(defs);
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: id,
    ...schema.json(),
    ...(definitions.length > 0
      ? { $defs: Object.fromEntries(definitions.map(([k, s]) => [k, s.json()])) }
      : {}),
  };
}

/** A schema and a function over what passes it: how untrusted data becomes a program's own value. */
export interface Reader<I, O> {
  readonly schema: Schema<I>;
  /** The function's result for a value that fits the schema; the schema's issues for one that does not. */
  read(value: unknown): Result<O>;
}

/**
 * Reads a value with `to`, which is called only with one that fits `schema`. `to` gets the value
 * itself, not a copy. A reader is no schema: `to` calls another reader's `read` for a part that has
 * one of its own.
 */
export function map<I, O>(schema: Schema<I>, to: (value: I) => O): Reader<I, O> {
  return {
    schema,
    read(value) {
      const result = validate(schema, value);
      return result.ok ? { ok: true, value: to(result.value) } : result;
    },
  };
}
