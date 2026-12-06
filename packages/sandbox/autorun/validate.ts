// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The autorun switch's value (docs/plan.md D109 row 4, D123): `"marked"`, the default, lets a
 * playground that carries the mark run when it comes near; `"off"` refuses every mark.
 * In `define.js` with the other validators, so that `configure()` throws at the call.
 */

export function validateAutorun(value: unknown): "marked" | "off" {
  if (value === "marked" || value === "off") return value;
  throw new TypeError(
    value === false
      ? 'autorun false is gone: the default "marked" runs only what the page marks `autorun`; use "off" to refuse every mark'
      : `autorun ${JSON.stringify(value)} must be "marked" or "off"`,
  );
}
