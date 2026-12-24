/**
 * What the model keeps of an option's value (docs/plan.md D220): a copy of its own of what is data, so
 * the page's own list may change afterwards, and a change is another content (`keep`, `same`).
 */
import type { PlaygroundOptions, PlaygroundUpdate } from "./model/types.ts";

/**
 * The options whose value is an object of the page's (a store, an element, the cells), which the
 * model keeps as it is: another object is another value. Any other value is data.
 */
const OBJECTS: ReadonlySet<string> = new Set<keyof PlaygroundOptions>([
  "cells",
  "storage",
  "editorExtensions",
  "element",
]);

/** A list, or an object of no class: what a value that is data is made of. */
const isData = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === Object.prototype || proto === null;
};

/**
 * A copy of `value`, frozen: of each list and each object of no class in it, member by member, read
 * once. Anything else is itself: a text, a playground, an element, a pattern, a function.
 */
function copy(value: unknown, at: string, holders: readonly unknown[] = []): unknown {
  if (!isData(value)) return value;
  if (holders.includes(value))
    throw new TypeError(`${at}: expected data that does not hold itself`);
  const within = [...holders, value];
  const inner = (member: unknown) => copy(member, at, within);
  return Object.freeze(
    Array.isArray(value)
      ? Array.from(value, inner)
      : Object.fromEntries(Object.entries(value).map(([key, member]) => [key, inner(member)])),
  );
}

/**
 * Makes each value of `given`, the caller's own keys, the model's own: a copy of what is data, so
 * nothing the page does to its list or to an object in it afterwards changes the model.
 */
export function keep(given: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(given))
    if (!OBJECTS.has(name)) given[name] = copy(value, `the option ${JSON.stringify(name)}`);
}

/** Whether two values, as the model keeps them, hold the same. */
const alike = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!isData(a) || !isData(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && alike(a[key], b[key]))
  );
};

/** Whether `a` and `b`, as the model keeps them (`keep`), are one value of the option `name`. */
export function same(name: keyof PlaygroundUpdate, a: unknown, b: unknown): boolean {
  return Object.is(a, b) || (!OBJECTS.has(name) && alike(a, b));
}
