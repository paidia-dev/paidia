// SPDX-License-Identifier: MIT OR Apache-2.0
/** Freezes `value` and every object in it, and gives it back. Functions stay as they are; `value` has no cycles. */
export function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}
