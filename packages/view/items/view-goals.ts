// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The goals of a proof (docs/protocol.md §5.3, docs/plan.md D95): each goal's name, if it has one,
 * its hypotheses, a rule and its conclusion. With several goals each has a heading; with none a
 * sentence says so. The tags of each text are pointed at as a tagged text's are (`view-tags.ts`).
 */
import { addDefaultSheet } from "../../core/styles.ts";
import type { Goal, Goals, TaggedText } from "../../protocol/index.ts";
import { h } from "../dom.ts";
import css from "./view-goals.css?raw";
import { taggable, tagger, wrapTags } from "./view-tags.ts";
import type { ItemViewFactory } from "./types.ts";

/**
 * One goal: its heading (`title`, where there are several), its name as text, the hypotheses, a
 * rule and the conclusion; `line` draws a text with its tags. Exported for its unit test alone, as
 * `view-tree` and `view-tags` test theirs on a fake document.
 */
export const goalSection = (
  goal: Goal,
  title: string | null,
  line: (value: TaggedText) => HTMLElement,
): HTMLElement =>
  h(
    "section",
    { class: "pg-goal", part: "goal" },
    title === null ? null : h("h4", { class: "pg-goal-title" }, title),
    goal.name === undefined ? null : h("p", { class: "pg-goal-name" }, h("bdi", {}, goal.name)),
    goal.hypotheses.length > 0
      ? h(
          "pre",
          { class: "pg-goal-hypotheses" },
          ...goal.hypotheses.flatMap((hyp) => [`${hyp.names.join(" ")} : `, line(hyp.type), "\n"]),
        )
      : null,
    h("hr", { class: "pg-goal-rule" }),
    h("pre", { class: "pg-goal-conclusion" }, line(goal.conclusion)),
  );

const view: ItemViewFactory = (host, first, ctx) => {
  addDefaultSheet(css);
  const root = h("div", { class: "pg-item pg-item-goals", part: "item-goals" });
  host.replaceChildren(root);
  let current = first;
  let shown: unknown;
  /** The words and the tags' state it was drawn with: a change of either draws it again. */
  let drawnWith = "";
  const tags = tagger(host, root, ctx, () => current);

  return {
    update(item) {
      current = item;
      const t = ctx.translator();
      const tagged = taggable(ctx, item);
      const key = `${t.lang}\0${t("noGoals")}\0${t("goalN", { n: 0, total: 0 })}\0${tagged}`;
      if (item.data === shown && key === drawnWith) return;
      shown = item.data;
      drawnWith = key;
      const line = (value: TaggedText): HTMLElement => {
        const span = h("span", { class: "pg-goal-text", lang: item.lang }, value.text);
        if (tagged && value.tags?.length) wrapTags(span, value.tags);
        return span;
      };
      const { goals } = item.data as Goals;
      root.replaceChildren(
        ...(goals.length === 0
          ? [h("p", { class: "pg-note-line" }, t("noGoals"))]
          : goals.map((goal, i) =>
              goalSection(
                goal,
                goals.length > 1 ? t("goalN", { n: i + 1, total: goals.length }) : null,
                line,
              ),
            )),
      );
      tags.drawn();
    },
    destroy() {
      tags.destroy();
      root.remove();
    },
  };
};

export default view;
