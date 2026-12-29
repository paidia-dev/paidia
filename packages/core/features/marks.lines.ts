/// <reference types="vite/client" />
/**
 * The `marks` feature's parts where there is no CodeMirror: on the static code, on `none` and before the
 * editor is there, and on the `plain` rung's field.
 *
 * `marksLines` draws what the page declares (docs/plan.md D90, D152, D188), so that its marks and a `diff`
 * fence's deleted lines are there from the static view to the editor and nothing moves;
 * `editor/markers.ts` draws the same in the editor. `plain` has none of it: its field has no line that is
 * not code.
 *
 * - **A line** gets the class of its mark, its sign from the sheet.
 * - **A word** is wrapped in `<mark>`, `<ins>` or `<del>`, a piece for each token it covers.
 * - **A deleted line** is an element of its own before the line it stood above.
 *
 * `rangesLines` draws what is marked and linked now (D39, D52, D261), as `marks.editor.ts` does: each piece in
 * a `<span>` that changes no line's size, so it may come at any time, on every rung.
 *
 * What is added holds no text: its words are in `data-text` and drawn by the sheet, so the code's text
 * stays the code. The lines are drawn again at each change of the code, and what is on them with them.
 */
import type { RemovedLine } from "../../data/diff-fence.ts";
import { type Marker, type MarkType, resolveMarkers } from "../../data/fence.ts";
import type { CodeRange } from "../../data/snapshot.ts";
import { turnPieces } from "../../data/turns.ts";
import { turnMark } from "../code-text.ts";
import { createTranslator, resolveLanguage } from "../i18n.ts";
import type { CodeLines, Disposer, LinesContext } from "../model/feature.ts";
import { addDefaultSheet } from "../styles.ts";
import css from "./marks.css?raw";

/** The feature's side, as the lines see what the page declares. */
export interface MarksLinesSide {
  /** What the page declares now. */
  declared(): { markers: readonly Marker[]; removed: readonly RemovedLine[] };
  /** `draw` is called when the page declares something else; the function returned ends that. */
  mounted(draw: () => void): Disposer;
}

/** The feature's side, as the lines see what is marked and linked. */
export interface RangesLinesSide {
  /** The ranges of the code as it is now. */
  ranges(): Readonly<Record<RangesKey, readonly CodeRange[]>>;
  /** The kind whose first range the reader asked to see, until an editor shows it. */
  goal(): RangesKey | undefined;
  /** The reader has scrolled away from it. */
  left(): void;
  /** `draw` is called when the ranges are others, with `scroll` to bring the goal into view; the function returned ends that. */
  mounted(draw: (scroll: boolean) => void): Disposer;
}

export type RangesKey = "marked" | "linked";

const WORD = { mark: "markMarked", ins: "markInserted", del: "markDeleted" } as const;

/** An element whose words the sheet draws from `data-text`. */
function drawn(tag: string, className: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.setAttribute("data-text", text);
  return element;
}

/** A deleted line's code: its text, and a mark for each character that turns the letters after it (D242). */
function deleted(text: string): HTMLElement {
  const del = document.createElement("del");
  for (const piece of turnPieces(text))
    del.append(piece.name === undefined ? drawn("span", "", piece.text) : turnMark(piece.name));
  return del;
}

/** Wraps `from` to `to` of the text of `element` in `tag`, a piece for each of its texts; what is given back unwraps it. */
function wrap(
  element: HTMLElement,
  from: number,
  to: number,
  tag: MarkType | "span",
  className: string,
): Disposer {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const pieces: [Text, number, number][] = [];
  let at = 0;
  for (let node = walker.nextNode() as Text | null; node && at < to; ) {
    const [start, end] = [Math.max(from - at, 0), Math.min(to - at, node.length)];
    if (start < end) pieces.push([node, start, end]);
    at += node.length;
    node = walker.nextNode() as Text | null;
  }
  const wraps = pieces.map(([node, start, end]) => {
    const piece = start > 0 ? node.splitText(start) : node;
    if (piece.length > end - start) piece.splitText(end - start);
    const mark = document.createElement(tag);
    mark.className = className;
    piece.replaceWith(mark);
    mark.append(piece);
    return mark;
  });
  return () => {
    for (const mark of wraps) mark.replaceWith(...mark.childNodes);
    element.normalize();
  };
}

/** The part for one playground's feature: called with the lines of each static code shown. */
export function marksLines(
  side: MarksLinesSide,
): (lines: CodeLines, context: LinesContext) => Disposer {
  return (lines, { rung }) => {
    if (rung === "plain") return () => {};
    addDefaultSheet(css);
    let undo: Disposer[] = [];
    const clear = () => {
      for (const one of undo.reverse()) one();
      undo = [];
    };
    const draw = () => {
      clear();
      const elements = lines.elements();
      const [any] = elements;
      if (!any) return;
      const t = createTranslator(resolveLanguage(any));
      const { markers, removed } = side.declared();
      const add = (element: HTMLElement, parent: Node, before: Node | null) => {
        parent.insertBefore(element, before);
        undo.push(() => element.remove());
      };
      // Words first: what is added to a line holds no text, so none of it moves them.
      const text = elements.map((line) => (line.textContent ?? "").replace(/\n$/, "")).join("\n");
      const found = resolveMarkers(text, markers);
      for (const { line, start, end, type } of found.words) {
        const element = elements[line - 1];
        if (element) undo.push(wrap(element, start, end, type, `pg-word-${type}`));
      }
      for (const { from, to, type, label } of found.lines) {
        for (const element of elements.slice(from - 1, to)) {
          element.classList.add(`pg-line-${type}`);
          undo.push(() => element.classList.remove(`pg-line-${type}`));
        }
        const first = elements[from - 1];
        if (!first) continue;
        // The words before a mark are the editor's, for a screen reader alone.
        const says = `${t(WORD[type])}${label ? ` ${label}` : ""}: `;
        add(drawn("span", "pg-sr", says), first, first.firstChild);
        if (!label) continue;
        // Before the button of an author's note (D206) and the line's feed, which starts the next row.
        const feed =
          first.querySelector(":scope > .pg-line-note-button") ??
          [...first.childNodes].find((node) => node.nodeValue === "\n") ??
          null;
        const shown = drawn("span", "pg-marks-label", ` ${label}`);
        shown.setAttribute("aria-hidden", "true");
        add(shown, first, feed);
      }
      const parent = any.parentNode as Node;
      for (const { before, text } of removed) {
        const row = document.createElement("span");
        row.className = "pg-line-del pg-removed-line";
        row.append(drawn("span", "pg-sr", `${t("markDeleted")}: `), deleted(text));
        add(row, parent, elements[before - 1] ?? null);
      }
    };
    const offs = [lines.onChange(draw), side.mounted(draw)];
    draw();
    return () => {
      for (const off of offs) off();
      clear();
    };
  };
}

/** The part that draws what is marked and linked now: called with the lines of each static code and field shown. */
export function rangesLines(side: RangesLinesSide): (lines: CodeLines) => Disposer {
  return (lines) => {
    addDefaultSheet(css);
    let undo: Disposer[] = [];
    const clear = () => {
      for (const one of undo.reverse()) one();
      undo = [];
    };
    // Smooth scrolling takes a while to come to the goal: only what was in view can leave it.
    let seen = false;
    const sight = new IntersectionObserver((entries) => {
      const visible = entries.at(-1)?.isIntersecting === true;
      if (seen && !visible) side.left();
      seen ||= visible;
    });
    const draw = (scroll: boolean) => {
      // A field draws its lines when asked for them, and tells of it: before what is on them goes.
      const elements = lines.elements();
      clear();
      const found = side.ranges();
      for (const [key, ranges] of Object.entries(found))
        for (const { start, end } of ranges)
          for (const [i, element] of elements.slice(start.line, end.line + 1).entries()) {
            const from = i === 0 ? start.character : 0;
            const length = (element.textContent ?? "").replace(/\n$/, "").length;
            const to = start.line + i === end.line ? end.character : length;
            undo.push(wrap(element, from, to, "span", `pg-${key}`));
          }
      sight.disconnect();
      const goal = side.goal();
      const line = goal && elements[found[goal][0]?.start.line ?? -1];
      if (!line) return;
      if (scroll) {
        seen = false;
        line.scrollIntoView({ block: "nearest" });
      }
      sight.observe(line);
    };
    const offs = [lines.onChange(() => draw(false)), side.mounted(draw)];
    draw(true);
    return () => {
      for (const off of offs) off();
      sight.disconnect();
      clear();
    };
  };
}
