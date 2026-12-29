// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The symbols that a reader types by a name (docs/plan.md D260), a JSON file of the package that the
 * manifest names (`editor.abbreviations`): `{ "to": "→", "<>": "⟨$0⟩" }`. The names are written without
 * the leader, and `$0` is where the reader types on.
 */
import { type Infer, record, refine, string } from "./schema.ts";
import { TURNS } from "./turns.ts";

export const MAX_ABBREVIATIONS = 8192;
/** A name ends at white space, so it has none. The space alone is a name too: it is a key of BQN's. */
const NAME = /^(?:\S{1,64}| )$/;
/** One line of what a reader sees: no control character, line break or character that turns the text (D242). */
const symbol = /* @__PURE__ */ string({
  maxLength: 64,
  pattern: /* @__PURE__ */ new RegExp(String.raw`^[^\p{Cc}\p{Zl}\p{Zp}${TURNS}]+$`, "u"),
});

export const abbreviationsFile = /* @__PURE__ */ refine(/* @__PURE__ */ record(symbol), (table) => {
  const names = Object.keys(table);
  if (names.length > MAX_ABBREVIATIONS) return `more than ${MAX_ABBREVIATIONS} names`;
  const bad = names.find((name) => !NAME.test(name));
  if (bad !== undefined)
    return `${JSON.stringify(bad)} is no name: 1 to 64 characters without white space, or one space`;
  const twice = names.find((name) => (table[name] as string).split("$0").length > 2);
  if (twice !== undefined) return `${JSON.stringify(twice)} has \`$0\` twice`;
  return undefined;
});
/** The symbols by their names. */
export type AbbreviationsFile = Infer<typeof abbreviationsFile>;
