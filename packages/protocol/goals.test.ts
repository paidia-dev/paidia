// SPDX-License-Identifier: MIT OR Apache-2.0
// Tags and the goals kind (docs/plan.md D95, D163): checked with the item, synchronously.
import { describe, expect, it } from "vitest";
import {
  GOALS_KIND,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOALS,
  MAX_HYPOTHESES,
  MAX_HYPOTHESIS_NAMES,
  MAX_HYPOTHESIS_NAME_LENGTH,
  MAX_TAG_ID_LENGTH,
  MAX_TAGS,
} from "./goals.ts";
import { itemsToText } from "./items-text.ts";
import { checkItem, type Item, KINDS } from "./outputs.ts";

const GOALS = "application/vnd.playground.goals+json";
const goals = {
  goals: [
    {
      hypotheses: [
        { names: ["n", "m"], type: { text: "nat", tags: [{ id: "t1", from: 0, to: 3 }] } },
      ],
      conclusion: { text: "n + m = m + n", tags: [{ id: "t2", from: 0, to: 1 }] },
    },
    { name: "succ", hypotheses: [], conclusion: { text: "True" } },
  ],
};
/** A goals item of `data`, with the id `g` unless `id` is null. */
const goalsItem = (data: unknown, id: string | null = "g") =>
  checkItem({ kind: GOALS, ...(id === null ? {} : { id }), data });

describe("goals and tags (D95)", () => {
  it("is a kind the host knows, and prints a goal as its name, hypotheses over a rule and the conclusion", () => {
    expect(Object.keys(KINDS)).toContain(GOALS);
    const item = goalsItem(goals);
    expect(typeof item).toBe("object");
    expect(itemsToText([item as Item])).toBe(
      "n m : nat\n====\nn + m = m + n\n\nsucc\n====\nTrue\n",
    );
  });

  it("keeps tags that fit a text and refuses the rest, with the reason", () => {
    const text = (tags: unknown) =>
      checkItem({ kind: "text/plain", id: "p", data: "a word here", tags });
    expect((text([{ id: "a", from: 2, to: 6 }]) as Item).tags).toHaveLength(1);
    // Nested and side by side are fine, the same span twice too.
    expect(
      typeof text([
        { id: "a", from: 0, to: 8 },
        { id: "b", from: 2, to: 5 },
        { id: "c", from: 2, to: 5 },
        { id: "d", from: 8, to: 11 },
      ]),
    ).toBe("object");
    expect(text([{ id: "a", from: 2, to: 12 }])).toMatch(/a ends past its text/);
    expect(
      text([
        { id: "a", from: 0, to: 1 },
        { id: "a", from: 2, to: 3 },
      ]),
    ).toMatch(/a is used twice/);
    expect(
      text([
        { id: "a", from: 0, to: 5 },
        { id: "b", from: 3, to: 8 },
      ]),
    ).toMatch(/b crosses another/);
    expect(text([{ id: "a", from: 3, to: 3 }])).toMatch(/at least one character/);
    // A code item's text is its `text`.
    const code = { language: "text", text: "abc" };
    const tagged = (to: number) =>
      checkItem({
        kind: "application/vnd.playground.code+json",
        id: "c",
        data: code,
        tags: [{ id: "a", from: 0, to }],
      });
    expect(typeof tagged(3)).toBe("object");
    expect(tagged(4)).toMatch(/past its text/);
  });

  it("checks a goal's tags with its data: past its text, crossing, an id twice in the item", () => {
    const withTags = (type: unknown, conclusion: unknown) =>
      goalsItem({ goals: [{ hypotheses: [{ names: ["h"], type }], conclusion }] });
    expect(withTags({ text: "ab", tags: [{ id: "a", from: 0, to: 3 }] }, { text: "x" })).toMatch(
      /a ends past its text/,
    );
    expect(
      withTags(
        { text: "abcd", tags: [{ id: "a", from: 0, to: 1 }] },
        { text: "xyz", tags: [{ id: "a", from: 0, to: 1 }] },
      ),
    ).toMatch(/a is used twice/);
    expect(
      withTags(
        {
          text: "abcd",
          tags: [
            { id: "a", from: 0, to: 2 },
            { id: "b", from: 1, to: 3 },
          ],
        },
        { text: "x" },
      ),
    ).toMatch(/b crosses another/);
  });

  it("holds the goals kind to the limits it exports, each one past them refused", () => {
    expect(GOALS_KIND).toBe(GOALS);
    const fits = (data: unknown) => typeof goalsItem(data) === "object";
    const goal = (hypotheses: unknown[] = []) => ({ hypotheses, conclusion: { text: "c" } });
    const many = <T>(n: number, make: (i: number) => T) =>
      Array.from({ length: n }, (_, i) => make(i));
    const hypothesis = (names: string[]) => ({ names, type: { text: "nat" } });
    expect(fits({ goals: many(MAX_GOALS, () => goal()) })).toBe(true);
    expect(fits({ goals: many(MAX_GOALS + 1, () => goal()) })).toBe(false);
    expect(fits({ goals: [goal(many(MAX_HYPOTHESES, () => hypothesis(["h"])))] })).toBe(true);
    expect(fits({ goals: [goal(many(MAX_HYPOTHESES + 1, () => hypothesis(["h"])))] })).toBe(false);
    const names = (n: number, length = 1) => [
      goal([hypothesis(many(n, (i) => `${i}`.padEnd(length, "x")))]),
    ];
    expect(fits({ goals: names(MAX_HYPOTHESIS_NAMES) })).toBe(true);
    expect(fits({ goals: names(MAX_HYPOTHESIS_NAMES + 1) })).toBe(false);
    expect(fits({ goals: names(1, MAX_HYPOTHESIS_NAME_LENGTH) })).toBe(true);
    expect(fits({ goals: names(1, MAX_HYPOTHESIS_NAME_LENGTH + 1) })).toBe(false);
    const named = (name: string) => ({ goals: [{ name, ...goal() }] });
    expect(fits(named("x".repeat(MAX_GOAL_NAME_LENGTH)))).toBe(true);
    expect(fits(named("x".repeat(MAX_GOAL_NAME_LENGTH + 1)))).toBe(false);
    expect(fits(named(""))).toBe(false);
    const tagged = (length: number) => ({
      goals: [
        {
          hypotheses: [],
          conclusion: { text: "c", tags: [{ id: "t".repeat(length), from: 0, to: 1 }] },
        },
      ],
    });
    expect(fits(tagged(MAX_TAG_ID_LENGTH))).toBe(true);
    expect(fits(tagged(MAX_TAG_ID_LENGTH + 1))).toBe(false);
  });

  it(`refuses more than ${MAX_TAGS} tags in an item, though each text holds fewer`, () => {
    const many = (n: number, at: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `t${at + i}`, from: i, to: i + 1 }));
    const text = "x".repeat(3000);
    const item = goalsItem({
      goals: [
        {
          hypotheses: [{ names: ["h"], type: { text, tags: many(2500, 0) } }],
          conclusion: { text, tags: many(2501, 2500) },
        },
      ],
    });
    expect(item).toMatch(new RegExp(`more than ${MAX_TAGS}`));
  });

  it("refuses tags on a kind with no text of its own, and tags on an item without an id", () => {
    expect(
      checkItem({
        kind: "application/vnd.playground.table+json",
        id: "t",
        data: { columns: [], rows: [] },
        tags: [{ id: "a", from: 0, to: 1 }],
      }),
    ).toMatch(/only a text\/plain or code item/);
    expect(
      checkItem({ kind: "text/plain", data: "ab", tags: [{ id: "a", from: 0, to: 1 }] }),
    ).toMatch(/needs an id/);
    // An empty id names nothing inspect could ask for.
    expect(
      checkItem({ kind: "text/plain", id: "", data: "ab", tags: [{ id: "a", from: 0, to: 1 }] }),
    ).toMatch(/needs an id, not empty/);
    expect(goalsItem(goals, null)).toMatch(/needs an id/);
    // A goals item without tags needs none.
    expect(typeof goalsItem({ goals: [{ hypotheses: [], conclusion: { text: "x" } }] }, null)).toBe(
      "object",
    );
  });
});
