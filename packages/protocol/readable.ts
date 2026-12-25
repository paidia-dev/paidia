// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Reads a value written for a later version of its schema (docs/plan.md D209): what names a word this
 * version does not know is left out, with only what depends on it, and the rest is held to the
 * schema as it is. A package comes to a page apart from the page's Paidia, and version 1 of the
 * protocol adds words, so a host may be older than a package it shows.
 *
 * - A word is one that a closed list may gain: `oneOf`, `literal`, a union with one of them, and a
 *   `refine` marked `word`. A value that is no word is a mistake, not an addition.
 * - An unknown word in a list leaves the list. An unknown word that a key holds leaves out the
 *   object that has the key, and so on outwards to the next list.
 * - A list marked `whole` counts only with every item (what a variant needs), so an unknown one
 *   leaves out what holds the list. One marked `some` counts while an item is left (what an output's
 *   kinds are, what a worker serves). `standIn` keeps the place of an item where places are named.
 * - A `strict` object with a key this version does not know says something it cannot follow.
 * - A rule that no longer holds because something was left out leaves out what it is about.
 * - What is left out is not held to the schema: a later version may give its other keys another form.
 */
import {
  array,
  type Issue,
  is,
  isOptional,
  isPlainObject,
  type LeftOut,
  MAX_ISSUES,
  type Result,
  type Schema,
  unknown,
} from "./schema.ts";

/** In place of a value that is left out. */
const OUT = Symbol("left out");

/** The most unknown words that a reason names: a package may have one in each of its files. */
export const MAX_NAMED = 8;

/** The longest word of a closed list is a vendor's kind, of 128 characters. */
const WORD = /^[A-Za-z][\w.+/-]{0,127}$/;

type Any = Schema<unknown>;
type Lists = {
  whole?: boolean;
  some?: boolean;
  standIn?: (left: readonly LeftOut[], given: unknown) => unknown;
};
type Bounds = { strict?: boolean };

/** Whether the schema is a closed list, which a later version may widen. */
export const isClosed = (schema: Any): boolean =>
  schema.word === true ||
  schema.kind === "enum" ||
  schema.kind === "literal" ||
  (schema.kind === "union" && (schema.args[0] as readonly Any[]).some(isClosed));

/** The word of `value` that `schema` may gain: a string's own, or the number of a later version. */
function wordOf(schema: Any, value: unknown): string | undefined {
  if (typeof value === "string") return WORD.test(value) ? value : undefined;
  const [known] = schema.args;
  const later =
    schema.kind === "literal" &&
    typeof known === "number" &&
    Number.isInteger(value) &&
    (value as number) > known;
  return later ? String(value) : undefined;
}

class Reading {
  readonly issues: Issue[] = [];
  /** The words left out, and where each stood. */
  readonly unknown: LeftOut[] = [];

  /** `value` as `schema` reads it, or `OUT`. What does not fit is in `issues`, but for what is left out. */
  read(schema: Any, value: unknown, path: string): unknown {
    const before = this.issues.length;
    const read = this.#read(schema, value, path);
    if (read === OUT) this.issues.length = before;
    return read;
  }

  #read(schema: Any, value: unknown, path: string): unknown {
    if (isClosed(schema)) {
      if (is(schema, value)) return value;
      const word = wordOf(schema, value);
      if (word !== undefined) return this.#out(path, word);
    } else if (schema.base && schema.rule) {
      const before = this.issues.length;
      const read = this.read(schema.base, value, path);
      if (read === OUT || this.issues.length > before) return read;
      // At the most issues a check says nothing of the next fault: the rule might read what was not checked.
      if (this.issues.length >= MAX_ISSUES) return read;
      const problem = schema.rule(read as never);
      if (problem === undefined) return read;
      if (read !== value) return OUT;
      this.issues.push({ path, message: problem });
      return read;
    } else if (schema.kind === "array" && Array.isArray(value))
      return this.#list(schema, value, path);
    else if (schema.kind === "object" && isPlainObject(value))
      return this.#object(schema, value, path);
    schema.check(value, path, this.issues);
    return value;
  }

  #out(path: string, word: string): symbol {
    this.unknown.push({ path, word });
    return OUT;
  }

  #list(schema: Any, value: readonly unknown[], path: string): unknown {
    const [item, { whole, some, standIn, ...bounds }] = schema.args as [Any, Lists];
    if (!array(unknown(), bounds).check(value, path, this.issues)) return value;
    const kept: unknown[] = [];
    let out = false;
    value.forEach((one, i) => {
      const before = this.unknown.length;
      const at = `${path}[${i}]`;
      const read = this.read(item, one, at);
      if (read !== OUT) kept.push(read);
      else if (standIn) {
        const inside = (u: LeftOut) => ({ ...u, path: u.path.slice(at.length).replace(/^\./, "") });
        kept.push(standIn(this.unknown.slice(before).map(inside), one));
      } else out = true;
    });
    if (out && (whole || (some && kept.length === 0))) return OUT;
    return out || kept.some((one, i) => one !== value[i]) ? kept : value;
  }

  #object(schema: Any, value: Readonly<Record<string, unknown>>, path: string): unknown {
    const [shape, { strict }] = schema.args as [Readonly<Record<string, Any>>, Bounds];
    const at = (key: string) => (path ? `${path}.${key}` : key);
    const changed: Record<string, unknown> = {};
    let out = false;
    for (const [key, held] of Object.entries(shape)) {
      if (!Object.hasOwn(value, key) || value[key] === undefined) {
        if (!isOptional(held)) this.issues.push({ path: at(key), message: "missing" });
        continue;
      }
      const read = this.read(held, value[key], at(key));
      if (read === OUT) out = true;
      else if (read !== value[key]) changed[key] = read;
    }
    if (strict)
      for (const key of Object.keys(value))
        if (!Object.hasOwn(shape, key)) out = this.#out(at(key), key) === OUT;
    if (out) return OUT;
    return Object.keys(changed).length > 0 ? { ...value, ...changed } : value;
  }
}

/** `value` read with `schema`, without what names a word that `schema` does not know. */
export function readKnown<T>(schema: Schema<T>, value: unknown): Result<T> {
  const reading = new Reading();
  const read = reading.read(schema, value, "");
  const { issues, unknown: words } = reading;
  if (issues.length > 0) return { ok: false, issues };
  if (read !== OUT) return { ok: true, value: read as T };
  const named = words.slice(0, MAX_NAMED).map((u) => `${u.path} ${JSON.stringify(u.word)}`);
  const more = words.length > MAX_NAMED ? ` and ${words.length - MAX_NAMED} more` : "";
  return {
    ok: false,
    issues: [
      {
        path: "",
        message: `needs a newer Paidia: this version does not know ${named.join(", ")}${more}`,
      },
    ],
  };
}
