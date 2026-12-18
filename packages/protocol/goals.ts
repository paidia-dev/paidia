// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Tags and the goals of a proof (docs/protocol.md §5.3, docs/plan.md D95): spans of an item's text
 * the reader can point at, and the goals kind, whose texts carry them. Everything here is checked
 * at once with the item it belongs to (`checkItem`), so a view never sees a tag that lies past its
 * text, crosses another or repeats an id.
 */
import type { Item } from "./outputs.ts";
import { array, type Infer, number, object, optional, refine, string } from "./schema.ts";

/** The most tags one item holds, in all its texts. */
export const MAX_TAGS: number = 5000;

/** The longest id of a tag, in UTF-16 code units. */
export const MAX_TAG_ID_LENGTH: number = 256;

/** The most goals one item of the goals kind holds. */
export const MAX_GOALS: number = 200;

/** The most hypotheses of one goal. */
export const MAX_HYPOTHESES: number = 1000;

/** The most names one hypothesis gives its type. */
export const MAX_HYPOTHESIS_NAMES: number = 64;

/** The longest name of a hypothesis, in UTF-16 code units. */
export const MAX_HYPOTHESIS_NAME_LENGTH: number = 256;

/** The longest name of a goal, in UTF-16 code units. */
export const MAX_GOAL_NAME_LENGTH: number = 256;

/**
 * A span of a text the reader can point at: UTF-16 offsets into that text, `to` past `from`, and
 * an `id` that `playground/inspect` names it by, used once in its item.
 */
export const tag = refine(
  object({
    id: string({ minLength: 1, maxLength: MAX_TAG_ID_LENGTH }),
    from: number({ integer: true, minimum: 0 }),
    to: number({ integer: true, minimum: 0 }),
  }),
  (t) => (t.to > t.from ? undefined : "a tag covers at least one character"),
);
export type Tag = Infer<typeof tag>;

/** The tags of one text: at most `MAX_TAGS`, which the item's count bounds again. */
export const tags = array(tag, { maxItems: MAX_TAGS });

/** A text of a goal, with the tags over it. */
export const taggedText = object({ text: string(), tags: optional(tags) });
export type TaggedText = Infer<typeof taggedText>;

/**
 * One goal: hypotheses (names and their type) over a conclusion, and the name the checker gives the
 * goal, if any (a case of an induction, a goal named by the proof): plain text, never markup.
 */
export const goal = object({
  name: optional(string({ minLength: 1, maxLength: MAX_GOAL_NAME_LENGTH })),
  hypotheses: array(
    object({
      names: array(string({ maxLength: MAX_HYPOTHESIS_NAME_LENGTH }), {
        maxItems: MAX_HYPOTHESIS_NAMES,
      }),
      type: taggedText,
    }),
    { maxItems: MAX_HYPOTHESES },
  ),
  conclusion: taggedText,
});
export type Goal = Infer<typeof goal>;

/** The texts of a set of goals that tags may cover: each hypothesis's type, then the conclusion. */
export const goalTexts = (data: { readonly goals: readonly Goal[] }): readonly TaggedText[] =>
  data.goals.flatMap((g) => [...g.hypotheses.map((h) => h.type), g.conclusion]);

/**
 * What is wrong with the tags over `texts`: more than `MAX_TAGS` in all, one past its text's end,
 * an id used twice, or two that cross (they nest or stand apart); undefined if nothing is.
 */
export function checkTags(
  texts: readonly { readonly text: string; readonly tags?: readonly Tag[] | undefined }[],
): string | undefined {
  // Counted first, so that no more than the limit is ever sorted.
  let count = 0;
  for (const t of texts) count += t.tags?.length ?? 0;
  if (count > MAX_TAGS) return `tags: more than ${MAX_TAGS} in the item`;
  const ids = new Set<string>();
  for (const { text, tags = [] } of texts) {
    // Outer before inner: by start, the longer first.
    const sorted = [...tags].sort((a, b) => a.from - b.from || b.to - a.to);
    const open: number[] = [];
    for (const t of sorted) {
      if (t.to > text.length) return `tags: ${t.id} ends past its text`;
      if (ids.has(t.id)) return `tags: ${t.id} is used twice`;
      ids.add(t.id);
      while (open.length > 0 && (open.at(-1) as number) <= t.from) open.pop();
      if (open.length > 0 && t.to > (open.at(-1) as number)) return `tags: ${t.id} crosses another`;
      open.push(t.to);
    }
  }
  return undefined;
}

/** The goals kind's data: at most `MAX_GOALS` goals, their tags checked with them. */
export const goals = refine(object({ goals: array(goal, { maxItems: MAX_GOALS }) }), (data) =>
  checkTags(goalTexts(data)),
);
export type Goals = Infer<typeof goals>;

/** The goals kind. */
export const GOALS_KIND = "application/vnd.playground.goals+json";

/**
 * The texts of a checked item that tags may cover, with their tags: a `text/plain` or code item's
 * own, or each text of its goals; none for any other kind.
 */
export function taggedTexts(it: Item): readonly TaggedText[] {
  if (it.kind === "text/plain" && typeof it.data === "string")
    return [{ text: it.data, tags: it.tags ?? [] }];
  if (it.kind === "application/vnd.playground.code+json")
    return [{ text: (it.data as { text: string }).text, tags: it.tags ?? [] }];
  if (it.kind === GOALS_KIND) return goalTexts(it.data as Goals);
  return [];
}
