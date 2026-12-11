// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A copy of `given`'s own keys that inherits nothing, each getter read once: what another script
 * of the page put on `Object.prototype` is no key of it. The one such copy in this repository.
 */
export const own = <T extends object>(given: T): T => Object.assign(Object.create(null), given);

/** What `given` holds at a path of members, each an object's own. */
export const member = (given: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (at, key) =>
      typeof at === "object" && at !== null && Object.hasOwn(at, key)
        ? (at as Record<string, unknown>)[key]
        : undefined,
    given,
  );

/** Freezes `value` and every object in it, and gives it back. Functions stay as they are; `value` has no cycles. */
export function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}
