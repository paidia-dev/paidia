// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The rules of the security switches as one list (docs/plan.md D119, D134), and what code outside
 * this directory asks of them: the values of a page or a build, checked and compared, one loop
 * each. No function here names a switch.
 *
 * `configure()` checks its argument with this module, so it is in the page's first script and
 * has no `import()`: `index.ts` adds each switch's page side, `node.ts` its Node side. `frame/` is
 * not in the list: it is the default itself, and no setting names it.
 *
 * The list and its members are frozen and nothing adds to it at run time. Each function takes the
 * list as its last parameter: a test gives a list with a switch more.
 *
 * A value counts only as an object's own key: each function reads a copy that inherits nothing
 * (`own` of `protocol/freeze.ts`), and what it returns inherits nothing. What another script of the page puts on
 * `Object.prototype`, a deep merge of the URL's parameters say, is no setting.
 */
import { own } from "../protocol/freeze.ts";
import { type AutorunOption, autorun } from "./autorun/validate.ts";
import { type CanvasOption, canvas } from "./canvas/validate.ts";
import { type MarkupOption, markup } from "./markup/validate.ts";
import { type NetworkOption, network } from "./network/validate.ts";
import { type RenderersOption, renderers } from "./renderers/validate.ts";
import type { Hook, SwitchRules } from "./switch.ts";
import { type ThreadsOption, threads } from "./threads/validate.ts";

/** The keys of each switch, which `SwitchOptions` joins: named here for the public types. */
export type {
  AutorunOption,
  CanvasOption,
  MarkupOption,
  NetworkOption,
  RenderersOption,
  ThreadsOption,
};

/** Every switch's rules, in the order their values are shown and recorded. */
export const RULES = Object.freeze([network, renderers, autorun, markup, threads, canvas] as const);

/**
 * The switches' keys, as `configure({ sandbox })` and the build's options take them: a key left
 * out is the default.
 */
export interface SwitchOptions
  extends NetworkOption,
    RenderersOption,
    AutorunOption,
    MarkupOption,
    ThreadsOption,
    CanvasOption {}

declare const values: unique symbol;

/**
 * A value for each switch, checked and frozen, on an object that inherits nothing (`checkSwitches`).
 * Opaque: a switch's value is read through the switch (`switchValue`), so that a loop reads all of
 * them and no other code names one.
 */
export interface SwitchValues {
  readonly [values]: true;
}

/** Any list of switches: the one above, or a test's. */
export type AnyRules = readonly SwitchRules<unknown>[];

/** The value of one switch. */
export const switchValue = <S>(from: SwitchValues, of: SwitchRules<S>): S =>
  (from as unknown as Readonly<Record<string, S>>)[of.id] as S;

/**
 * `given` as `checkSwitches` takes it, copied (`own`). Throws a `TypeError` for what is no
 * object, and for a key that is neither a switch's nor `also`; `prefix` comes first in its text.
 */
export function onlySwitches(
  given: unknown,
  prefix = "",
  also?: string,
  rules: AnyRules = RULES,
): Readonly<Record<string, unknown>> {
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new TypeError(`${prefix}expected an object, got ${JSON.stringify(given)}`);
  const keys = own(given as Readonly<Record<string, unknown>>);
  for (const [key, value] of Object.entries(keys))
    if (value !== undefined && key !== also && !rules.some((s) => s.id === key))
      throw new TypeError(`${prefix}unknown key ${JSON.stringify(key)}`);
  return keys;
}

/**
 * A value for each switch: what `given` has under its id, checked (the switch's `TypeError` says
 * what is wrong), else `base`'s, else the default. What else `given` holds is its caller's to
 * check (`onlySwitches`). `prefix` comes before each switch's name in the error.
 */
export function checkSwitches(
  given: object,
  base?: SwitchValues,
  prefix = "",
  rules: AnyRules = RULES,
): SwitchValues {
  const keys = own(given as Readonly<Record<string, unknown>>);
  const checked = rules.map((s) => {
    const value = keys[s.id];
    if (value === undefined) return [s.id, base ? switchValue(base, s) : s.default];
    return [s.id, s.validate(value, prefix + s.id)];
  });
  return Object.freeze(own(Object.fromEntries(checked))) as SwitchValues;
}

/** Whether these values need the page side that gives `hook` (`SwitchRules.loads`). */
export const needsHook = (from: SwitchValues, hook: Hook, rules: AnyRules = RULES): boolean =>
  rules.some((s) => s.hook === hook && s.loads(switchValue(from, s)));

/** Whether `next` is at least as strict as `current` for every switch (D119). */
export const stricterBy = (
  next: SwitchValues,
  current: SwitchValues,
  rules: AnyRules = RULES,
): boolean => rules.every((s) => s.stricter(switchValue(next, s), switchValue(current, s)));
