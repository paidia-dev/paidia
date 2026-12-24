// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A small schema library: each schema validates untrusted data, gives its
 * TypeScript type by inference, and keeps what it was made from, which
 * `schema-json.ts` prints as JSON Schema (draft 2020-12) for implementers in
 * other languages. Printing is no page's work, so the printer is not here.
 *
 * Why not zod or valibot (decided 2026-11-30, docs/plan.md D2): zod 4 probes
 * `new Function` to decide whether to compile its validators, which a page
 * under the stack's CSP reports as a violation; valibot would do, but the
 * subset needed here is ~200 lines, and one less package reaches every
 * page. Validation runs on the page (every message from a
 * frame, every output item) and in the frame (every message from the page).
 */

import { freeze } from "./freeze.ts";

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
  /** What the schema was made from (its constructor's arguments), for `schema-json.ts`. */
  readonly args: readonly unknown[];
  /** Of a schema with a rule of its own (`refine`): what it checks before the rule, and the rule. */
  readonly base?: Schema<unknown>;
  readonly rule?: (value: never) => string | undefined;
  /** A rule over single words, which a later version may widen as it does a closed list (`readable.ts`). */
  readonly word?: true;
  /** Phantom: carries T for `Infer`. */
  readonly _type?: T;
}

export interface Optional<T> extends Schema<T> {
  readonly optional: true;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

/**
 * What a value is, with its article: `null`, `undefined`, `an array`, `an object`, `a string`. An
 * object that no schema takes for one, since it is of a class, is `an object of a class`.
 */
const kindOf = (value: unknown): string =>
  value === null || value === undefined
    ? String(value)
    : Array.isArray(value)
      ? "an array"
      : typeof value !== "object"
        ? `a ${typeof value}`
        : isPlainObject(value)
          ? "an object"
          : "an object of a class";

/**
 * A schema, frozen with what it was made from (a shape, a list of values, options): nothing
 * changes what it accepts after it is made, also not a script that imports the same module.
 */
export function make<T>(
  kind: string,
  check: (value: unknown, path: string, issues: Issue[]) => boolean,
  ...args: unknown[]
): Schema<T> {
  return Object.freeze({ kind, check, args: freeze(args) });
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

/**
 * The issues in one line each, for an error message: with `most`, the first so many, and a line that
 * says how many more there are. A list may have an issue in each of its entries.
 */
export function formatIssues(issues: readonly Issue[], most = issues.length): string {
  const lines = issues.slice(0, most).map((i) => `${i.path || "(root)"}: ${i.message}`);
  if (issues.length > most) lines.push(`and ${issues.length - most} more`);
  return lines.join("\n");
}

/**
 * A string, with a length and a pattern if given. The pattern is frozen with the schema, so one
 * with the `g` or `y` flag, whose `test()` moves `lastIndex`, is refused here with a `TypeError`.
 */
export function string(
  options: { pattern?: RegExp; minLength?: number; maxLength?: number } = {},
): Schema<string> {
  const { pattern } = options;
  if (pattern?.global || pattern?.sticky)
    throw new TypeError(
      `string(): the pattern ${pattern} has the g or y flag, whose test() moves lastIndex; a schema's pattern is frozen`,
    );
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
      if (pattern && !pattern.test(value)) {
        issues.push({ path, message: `does not match ${pattern.source}` });
        return false;
      }
      return true;
    },
    options,
  );
}

/**
 * A path inside a package: relative, forward slashes, no `..`, no scheme; what the host appends to
 * the package's base URL. `manifest.ts` gives it on. It is here because a sandbox frame checks the
 * entry it is told to start by it (`frame/messages.ts`), and holds this module and no schema of a
 * manifest.
 */
export const packagePath = string({
  pattern: /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._@+-]+(?:\/[A-Za-z0-9._@+-]+)*$/,
  maxLength: 512,
});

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
    options,
  );
}

export function boolean(): Schema<boolean> {
  return make("boolean", (value, path, issues) => {
    if (typeof value === "boolean") return true;
    issues.push({ path, message: `expected a boolean, got ${kindOf(value)}` });
    return false;
  });
}

export function oneOf<const T extends readonly string[]>(values: T): Schema<T[number]> {
  return make(
    "enum",
    (value, path, issues) => {
      if (typeof value === "string" && values.includes(value)) return true;
      issues.push({ path, message: `expected one of ${values.join(", ")}` });
      return false;
    },
    values,
  );
}

/** Anything at all: its own kind decides later (an item's `data`). */
export function unknown(): Schema<unknown> {
  return make("unknown", () => true);
}

/** A word that a reader left out (`readable.ts`), and where it stood in what it was read from. */
export interface LeftOut {
  readonly path: string;
  readonly word: string;
}

/**
 * An array of `item`: at most `maxItems`, and with `unique` no item twice (compared by `===`). The
 * other three are for a reader that leaves out what it does not know (`readable.ts`): with `whole` the
 * list counts only with every item, with `some` only while one is left; `standIn` makes what keeps the
 * place of one left out, from the words it named, each with its place in the item, and the item as it
 * was given.
 */
export function array<T>(
  item: Schema<T>,
  options: {
    maxItems?: number;
    unique?: boolean;
    whole?: boolean;
    some?: boolean;
    standIn?: (left: readonly LeftOut[], given: unknown) => T;
  } = {},
): Schema<T[]> {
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
      if (options.unique && new Set(value).size !== value.length) {
        issues.push({ path, message: "an item appears twice" });
        return false;
      }
      let ok = true;
      value.forEach((element, i) => {
        if (!item.check(element, `${path}[${i}]`, issues)) ok = false;
      });
      return ok;
    },
    item,
    options,
  );
}

export function optional<T>(schema: Schema<T>): Optional<T> {
  return Object.freeze({ ...schema, optional: true });
}

/** Whether an object may leave out the key this schema checks: its own mark, never an inherited one. */
export const isOptional = (schema: Schema<unknown>): boolean => Object.hasOwn(schema, "optional");

type Shape = { readonly [key: string]: Schema<unknown> };
type OptionalKeys<S extends Shape> = {
  [K in keyof S]: S[K] extends Optional<unknown> ? K : never;
}[keyof S];
type RequiredKeys<S extends Shape> = Exclude<keyof S, OptionalKeys<S>>;
type Simplify<T> = { [K in keyof T]: T[K] } & {};
export type InferObject<S extends Shape> = Simplify<
  { [K in RequiredKeys<S>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }
>;

/** What `object()` says of a member that it needs and the value lacks; `union()` counts them. */
const MISSING = "missing";

/** Whether a value is an object of keys alone: no array, and of no class. */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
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
          if (!isOptional(schema)) {
            issues.push({ path: at, message: MISSING });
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
    shape,
    options,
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
    item,
  );
}

/**
 * A schema checked by a rule besides its base; for cross-field rules. It prints as its base. With
 * `word`, the values are words, and a later version may allow what the rule refuses now.
 */
export function refine<T>(
  base: Schema<T>,
  rule: (value: T) => string | undefined,
  options: { word?: true } = {},
): Schema<T> {
  const made = make<T>(
    base.kind,
    (value, path, issues) => {
      if (!base.check(value, path, issues)) return false;
      const problem = rule(value as T);
      if (problem === undefined) return true;
      issues.push({ path, message: problem });
      return false;
    },
    ...base.args,
  );
  return Object.freeze({ ...made, ...options, base, rule });
}

export function literal<const T extends string | number | boolean | null>(expected: T): Schema<T> {
  return make(
    "literal",
    (value, path, issues) => {
      if (value === expected) return true;
      issues.push({ path, message: `expected ${JSON.stringify(expected)}` });
      return false;
    },
    expected,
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
    name,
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
    items,
  );
}

/** How far below the place `from` the place `at` is: its keys and indexes; 0 for `from` itself. */
const below = (from: string, at: string): number =>
  at.length === from.length ? 0 : at.slice(from.length + 1).split(/[.[]/).length;

/**
 * The first alternative that fits. Where none does, the issues of the one nearest to the value, each
 * at its place:
 *
 * 1. the one that lacks the fewest members it needs of the value itself. A member that is there and
 *    wrong shows which form was meant; one that is missing does not;
 * 2. then the one that goes furthest into the value: it took the form of more of it;
 * 3. then the one with the fewest issues, then the first.
 *
 * An alternative that refuses the value itself (an object, where the value is a number) is nearest
 * only if all do. Then one issue there says what was expected: of literals, all of them; else what
 * each alternative found, the same words once.
 */
export function union<const T extends readonly Schema<unknown>[]>(
  alternatives: T,
): Schema<Infer<T[number]>> {
  const literals = alternatives.every((schema) => schema.kind === "literal")
    ? `expected one of ${alternatives.map((schema) => JSON.stringify(schema.args[0])).join(", ")}`
    : undefined;
  return make(
    "union",
    (value, path, issues) => {
      const here = new Set<string>();
      let nearest: Issue[] = [];
      let lacks = 0;
      let reach = 0;
      for (const schema of alternatives) {
        const mine: Issue[] = [];
        if (schema.check(value, path, mine)) return true;
        let lacking = 0;
        let far = 0;
        for (const issue of mine) {
          const steps = below(path, issue.path);
          if (steps === 1 && issue.message === MISSING) lacking += 1;
          far = Math.max(far, steps);
        }
        if (far === 0) for (const issue of mine) here.add(issue.message);
        else if (
          reach === 0 ||
          lacking < lacks ||
          (lacking === lacks && (far > reach || (far === reach && mine.length < nearest.length)))
        ) {
          nearest = mine;
          lacks = lacking;
          reach = far;
        }
      }
      // One by one: a list may have more issues than a call takes arguments.
      if (reach > 0) for (const issue of nearest) issues.push(issue);
      else {
        const found = [...here].join("; ");
        const message =
          literals ??
          (here.size === 1 ? found : `fits none of ${alternatives.length} alternatives: ${found}`);
        issues.push({ path, message });
      }
      return false;
    },
    alternatives,
  );
}

/**
 * A recursive schema (a tree's children are trees). It prints as a reference to `$defs/<name>`,
 * which `document` of `schema-json.ts` fills in from its `defs`.
 */
export function lazy<T>(name: string, thunk: () => Schema<T>): Schema<T> {
  return make("lazy", (value, path, issues) => thunk().check(value, path, issues), name);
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
