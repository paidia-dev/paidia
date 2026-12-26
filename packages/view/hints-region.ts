// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An exercise's hints and solution (docs/plan.md D172): a region below the code (D140,
 * `regions.ts`), so that nothing of it moves the code. First the row of Hint and Solution, unless
 * the page's toolbar names one of them and so says where they stand; below it what the reader opened. The
 * hints are a list, in Markdown, through the same door as an author's notes (D206); the solution is the lines it changes in the reader's code, drawn as a
 * compare pane draws them (D90) and again at each edit, with a button that puts it in the editor
 * and then, until the code changes again, takes it back. The solution is text, never markup.
 *
 * The region is a named group; focus stays where the reader pressed, what a press opened is
 * scrolled into the window, and the playground's live region says a new hint (`playground.ts`).
 * A page without hints downloads none of it.
 */
import { codeText } from "../core/code-text.ts";
import { type DiffLine, diffText } from "../core/diff.ts";
import { noteNodes } from "../core/note-nodes.ts";
import { render } from "../core/queries/markup.ts";
import { addDefaultSheet } from "../core/styles.ts";
import type { DrawnControl } from "./controls.ts";
import { buttonNames, h, keyedList, set, setText, turning } from "./dom.ts";
import css from "./hints-region.css?raw";
import { diffLine, useMarksSheet } from "./marks-sheet.ts";
import { holdPress } from "./press.ts";
import type { ExerciseHelp, RegionView } from "./regions.ts";

/**
 * Past so many lines or characters of the reader's code the solution is drawn alone, not compared: a
 * link may hold a million.
 */
const COMPARED = { lines: 2000, characters: 100_000 };

const sameLine = (a: DiffLine | undefined, b: DiffLine | undefined): boolean =>
  a !== undefined && b !== undefined && a.kind === b.kind && a.text === b.text;

/** The solution's lines, with what they change in `code`. */
function linesOf({ text, code }: { text: string; code: string }): {
  lines: readonly DiffLine[];
  equal: boolean;
} {
  const { lines: most, characters } = COMPARED;
  if (code.length > characters || code.split("\n", most + 1).length > most)
    return {
      lines: text.split("\n").map((line) => ({ kind: "same", text: line })),
      equal: code === text,
    };
  const { lines, inserted, deleted } = diffText(code, text);
  return { lines, equal: inserted + deleted === 0 };
}

/** What was open of each playground when it was last drawn: a view made again scrolls to nothing. */
const seen = new WeakMap<object, { hints: number; solution: boolean }>();

export const view: RegionView<ExerciseHelp> = (host, ctx) => {
  addDefaultSheet(css);
  const bar = h("div", { class: "pg-hints-bar pg-one-row", part: "hints-bar" });
  let controls: readonly DrawnControl[] | undefined;
  const list = h("ol", { class: "pg-hint-list", part: "hint-list" });
  const hints = keyedList<{ n: number; text: string }>(
    list,
    null,
    ({ n }) => String(n),
    () => {
      // The page's words, in its own language and direction, whatever the playground's are.
      const text = h("div", { class: "pg-hint-text", dir: "auto" });
      let source: string | undefined;
      return {
        node: h("li", undefined, text),
        update(hint) {
          if (hint.text === source) return;
          source = hint.text;
          // At once, and with what the renderer adds to it, a list or a link to press, once it is there.
          text.replaceChildren(...noteNodes(source));
          void render([{ kind: "markdown", value: source }]).then(({ nodes }) => {
            if (nodes && source === hint.text) text.replaceChildren(nodes);
          });
        },
      };
    },
  );
  const lines = h("div", {
    class: "pg-compare pg-solution-diff",
    part: "solution-diff",
    role: "group",
  });
  /** The lines as they are drawn: an edit draws again only what it changed. */
  let drawn: readonly DiffLine[] = [];
  function drawLines(next: readonly DiffLine[]): void {
    let head = 0;
    while (sameLine(drawn[head], next[head])) head++;
    let tail = 0;
    const most = Math.min(drawn.length, next.length) - head;
    while (tail < most && sameLine(drawn.at(-1 - tail), next.at(-1 - tail))) tail++;
    for (const gone of [...lines.children].slice(head, drawn.length - tail)) gone.remove();
    const end = lines.children[head] ?? null;
    for (const line of next.slice(head, next.length - tail))
      lines.insertBefore(diffLine(line, undefined, codeText), end);
    drawn = next;
  }
  // Says that nothing is left to change, and that the button's press replaced the code; its undo is said by the
  // playground's live region, since an edit takes these words away too.
  const same = h("p", { class: "pg-solution-same", role: "status" });
  const useText = h("span", {});
  const undoText = h("span", {});
  const use = h(
    "button",
    {
      type: "button",
      ...buttonNames("use-solution"),
      onclick: (event: MouseEvent) => {
        if (!turns.takes(event)) return;
        // As it is drawn: the press is what the reader read.
        const undo = turns.turned;
        void ctx.feature("hints").then((api) => {
          if (!undo) api.useSolution({ by: event });
          else if (api.undoSolution({ by: event })) ctx.tell("srCodeBack");
        });
      },
    },
    h("span", { class: "pg-says" }, useText, undoText),
  );
  /** The solution is the code. */
  let used = false;
  const press = holdPress(use, () => turns.turn(used));
  const turns = turning(use, useText, undoText, press);
  const solution = h("div", { class: "pg-solution-shown" }, lines, same, use);
  const open = h("div", { class: "pg-hints-open" }, list);
  const group = h("div", { class: "pg-hints", part: "hints", role: "group" });
  host.append(group);

  /** The row of the two controls, each there while the page wrote something for it. */
  function drawBar(given: ExerciseHelp["controls"]): void {
    if (!given || !ctx.draw) {
      bar.remove();
      return;
    }
    controls ??= [ctx.draw("hint"), ctx.draw("solution")];
    let at: ChildNode | null = bar.firstChild;
    for (const control of controls) {
      control.update();
      if (control.hidden) control.node.remove();
      else if (control.node !== at) bar.insertBefore(control.node, at);
      else at = at.nextSibling;
    }
    if (!bar.parentNode) group.prepend(bar);
  }

  function drawSolution(given: ExerciseHelp["solution"]): void {
    if (!given) {
      solution.remove();
      return;
    }
    const t = ctx.translator;
    useMarksSheet();
    const compared = linesOf(given);
    set(lines, "aria-label", t("solution"));
    drawLines(compared.lines);
    used = given.used;
    // Also what a screen reader hears of the button's press.
    setText(same, used ? t("codeReplaced") : compared.equal ? t("compareNone") : "");
    setText(useText, t("useSolution"));
    setText(undoText, t("undo"));
    turns.turn(used);
    // It stays after its press, which holds the reader's focus.
    set(use, "hidden", !given.usable);
    if (!solution.parentNode) open.append(solution);
  }

  /** Scrolls to what a press of the reader's opened, where the window does not show it. */
  function reveal(now: { hints: number; solution: boolean }): void {
    const was = seen.get(ctx.key) ?? { hints: 0, solution: false };
    seen.set(ctx.key, now);
    const opened =
      now.solution && !was.solution
        ? solution
        : now.hints === was.hints + 1
          ? hints.nodeOf(String(now.hints))
          : undefined;
    // Once it is on the page; at once, so that nothing moves on its own.
    if (opened instanceof Element && navigator.userActivation?.isActive)
      queueMicrotask(() => opened.scrollIntoView({ block: "nearest", behavior: "instant" }));
  }

  return {
    update(given) {
      set(group, "aria-label", ctx.translator("hintsLabel"));
      drawBar(given?.controls);
      const shown = given?.hints ?? [];
      hints.set(shown.map((text, i) => ({ n: i + 1, text })));
      drawSolution(given?.solution);
      if (shown.length === 0 && !given?.solution) open.remove();
      else if (!open.parentNode) group.append(open);
      reveal({ hints: shown.length, solution: given?.solution !== undefined });
    },
    destroy() {
      for (const control of controls ?? []) control.destroy();
      hints.destroy();
      group.remove();
    },
  };
};
