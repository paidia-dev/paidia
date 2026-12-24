// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, expectTypeOf, it } from "vitest";
import {
  ATTRIBUTES,
  type AttributeRow,
  type AttributeTable,
  type PlaygroundAttribute,
  type PropertyOf,
  propertyOf,
  type SiteDefault,
} from "./attributes.ts";
import {
  type Defaults,
  defaultText,
  FENCE_DEFAULTS,
  type FenceDefaults,
  PAGE_DEFAULTS,
  wrongDefaults,
} from "./defaults.ts";

type Table = typeof ATTRIBUTES;

/** What a default of a row may be. */
type ValueOf<R extends AttributeRow> = R["type"] extends "boolean"
  ? boolean
  : R["type"] extends "number" | "duration-ms"
    ? number
    : R extends { readonly flag: true }
      ? boolean | string
      : R["type"] extends "words"
        ? string
        : R extends { readonly values: readonly (infer W)[] }
          ? W
          : string;

/** The defaults that the rows whose `site` is one of `S` have. */
type DefaultsOf<S extends SiteDefault> = {
  [K in PlaygroundAttribute as Table[K]["site"] extends S ? PropertyOf<Table, K> : never]?:
    | ValueOf<Table[K]>
    | undefined;
};

/** A value the row takes. */
const fitting = ({ type, values }: AttributeRow): unknown =>
  type === "boolean"
    ? true
    : type === "number" || type === "duration-ms"
      ? 500
      : (values?.[0] ?? "a");

it("takes a default for each row that has one, and for no other (D228)", () => {
  for (const [name, row] of Object.entries(ATTRIBUTES as AttributeTable)) {
    const key = propertyOf(name, row);
    const takes = [PAGE_DEFAULTS, FENCE_DEFAULTS].map(
      (keys) => wrongDefaults({ [key]: fitting(row) }, keys) === undefined,
    );
    const expected = { all: [true, true], page: [true, false], one: [false, false] };
    expect(takes, name).toEqual(expected[row.site === "setting" ? "one" : (row.site ?? "one")]);
    if (takes[0])
      expect(wrongDefaults({ [key]: {} }, PAGE_DEFAULTS)).toContain(`${key} {} must be `);
  }
  // The build's list is the page's without what a page's own script alone may say.
  const more = [...PAGE_DEFAULTS.keys()].filter((key) => !FENCE_DEFAULTS.has(key));
  expect(more).toEqual(["share", "storage"]);
  expectTypeOf<FenceDefaults>().toEqualTypeOf<DefaultsOf<"all">>();
  expectTypeOf<Defaults>().toEqualTypeOf<DefaultsOf<"all" | "page">>();
});

it("says what a value must be, and names the keys there are", () => {
  const wrong = (given: object) => wrongDefaults({ ...given }, FENCE_DEFAULTS);
  expect(wrong({ editor: "rich" })).toBe(
    'editor "rich" must be "none", "plain", "basic" or "full"',
  );
  expect(wrong({ runTimeoutMs: 0 })).toBe(
    "runTimeoutMs 0 must be a number of milliseconds above 0",
  );
  expect(wrong({ disable: "hover zzz" })).toMatch(
    /^disable "hover zzz" must be a text of words of "semantic-tokens", .*, not "zzz"$/,
  );
  // Words stand apart by white space, as the static view reads them.
  expect(wrong({ disable: "hover,folding" })).toMatch(/, not "hover,folding"$/);
  expect(wrong({ toolbar: "Run copy" })).toBe(
    'toolbar "Run copy" must be a text of the words that the attribute `toolbar` takes, not "Run"',
  );
  expect(wrong({ live: Array.from({ length: 17 }, (_, i) => `o${i}`).join(" ") })).toMatch(
    /takes, at most 16$/,
  );
  for (const empty of [{ tabs: " " }, { editor: "" }, { inputs: "" }])
    expect(wrong(empty), JSON.stringify(empty)).toMatch(/ must be /);
  expect(wrong({ remote: "x" })).toMatch(/^unknown key "remote": the keys are tabs, editor, /);
  expect(wrong({ inputs: true, tabs: "run.figures", wrap: undefined })).toBeUndefined();
});

it("writes a default as its attribute's text: words one space apart, a word without spaces", () => {
  const text = (name: PlaygroundAttribute, value: unknown) =>
    defaultText((ATTRIBUTES as AttributeTable)[name] as AttributeRow, value);
  expect(text("inputs", true)).toBe("");
  expect(text("inputs", "stdin,argv")).toBe("stdin argv");
  expect(text("disable", " hover\n folding ")).toBe("hover folding");
  expect(text("editor", " basic ")).toBe("basic");
  expect(text("run-timeout", 500)).toBe("500");
});
