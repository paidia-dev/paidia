/**
 * What a caller gives a call that acts (docs/plan.md D229), checked at the call: which options it takes and
 * what each may be. A name it does not know, a string where a list is read and a `by` that is another word
 * than `"site"` are a `TypeError` that names the option, for plain JavaScript, where each was ignored or
 * misread.
 */

import type { By } from "../kernel/index.ts";
import { own } from "../protocol/freeze.ts";
import {
  array,
  boolean,
  formatIssues,
  is,
  type Issue,
  number,
  record,
  refine,
  type Schema,
  string,
  union,
  unknown,
} from "../protocol/schema.ts";
import type { ActOptions, RunOptions } from "./model/types.ts";

type Takes<T> = { readonly [K in keyof T]-?: Schema<unknown> };

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/**
 * Who asks (D115), the same word in every call. An object is taken as it is: whether it is the reader's
 * press, a token of the kernel's or neither, which is the site's call, only the kernel can say.
 */
const BY = refine(unknown(), (by) =>
  by === "site" || isObject(by)
    ? undefined
    : `expected the event that caused the call, or "site" for the site's own call, not ${JSON.stringify(by)}`,
);

/** A place as the protocol counts it. */
const isPlace = (place: unknown): boolean =>
  isObject(place) &&
  typeof (place as { line?: unknown }).line === "number" &&
  typeof (place as { character?: unknown }).character === "number";

/** A range in either of its forms (`RangeInput`), as `resolveRange` reads it; where it lies is the run's to say. */
const RANGE = refine(unknown(), (range) => {
  const { from, to, start, end } = (isObject(range) ? range : {}) as Record<string, unknown>;
  return (typeof from === "number" && typeof to === "number") || (isPlace(start) && isPlace(end))
    ? undefined
    : "expected a range, { from, to } in offsets or { start, end } in positions";
});

const RUN: Takes<RunOptions> = {
  args: unknown(),
  stdin: string(),
  argv: array(string()),
  options: record(string()),
  range: RANGE,
  timeoutMs: number({ minimum: 0 }),
  signal: refine(unknown(), (signal) =>
    isObject(signal) && "aborted" in signal ? undefined : "expected an AbortSignal",
  ),
  live: boolean(),
  by: BY,
};

const ACT: Takes<ActOptions> = {
  output: string(),
  item: string(),
  action: string(),
  args: unknown(),
  by: BY,
};

const OUTPUTS = union([string(), array(string())]);

/** The caller's own keys of `options`, each one of `takes` that fits; `undefined` is absent, and `null` is no value. */
function given<T extends object>(
  call: string,
  options: T | undefined,
  takes: Takes<T>,
): Partial<T> {
  // Inherits nothing: a `by` on `Object.prototype` is no press.
  if (options === undefined) return own({});
  const names = Object.keys(takes);
  if (!isObject(options))
    throw new TypeError(`${call}(): expected an object with the options ${names.join(", ")}`);
  const mine = own(options) as Partial<T>;
  const issues: Issue[] = [];
  for (const [name, value] of Object.entries(mine)) {
    if (!Object.hasOwn(takes, name))
      throw new TypeError(
        `${call}(): unknown option ${JSON.stringify(name)}: the options are ${names.join(", ")}`,
      );
    if (value === undefined) delete mine[name as keyof T];
    else takes[name as keyof T].check(value, `${call}({ ${name} })`, issues);
  }
  if (issues.length > 0) throw new TypeError(formatIssues(issues));
  return mine;
}

/** `run()`'s arguments. */
export function forRun(outputs: unknown, options: RunOptions | undefined): RunOptions {
  if (outputs !== undefined && !is(OUTPUTS, outputs))
    throw new TypeError(
      "run(outputs): expected an output's id, a list of them, or nothing for what Run runs",
    );
  return given("run", options, RUN);
}

/** `act()`'s argument: the item's button, whole. */
export function forAct(options: ActOptions): ActOptions {
  const mine = given("act", options, ACT);
  for (const name of ["output", "item", "action"] as const)
    if (mine[name] === undefined) throw new TypeError(`act({ ${name} }): missing`);
  return mine as ActOptions;
}

/** Who asks, of a call that takes `by` alone or beside what `more` names. */
export const byOf = (
  call: string,
  options: { readonly by?: By } | undefined,
  ...more: string[]
): By =>
  given<{ readonly by?: By }>(
    call,
    options,
    Object.assign(Object.fromEntries(more.map((name) => [name, unknown()])), { by: BY }),
  ).by ?? "site";
