/// <reference types="vite/client" />
/**
 * The `marks` feature's part on the static code (docs/plan.md D90, D152, D188): on `none`, and on `basic`
 * and `full` until the editor is there, so that a page's marks and a `diff` fence's deleted lines
 * are there from the static view to the editor and nothing moves. No CodeMirror; `editor/markers.ts`
 * draws the same in the editor. The `plain` rung draws none: its field has no line that is not code.
 *
 * - **A line** gets the class of its mark, its sign from the sheet.
 * - **A word** is wrapped in `<mark>`, `<ins>` or `<del>`, a piece for each token it covers.
 * - **A deleted line** is an element of its own before the line it stood above.
 *
 * What is added holds no text: its words are in `data-text` and drawn by the sheet, so the code's text
 * stays the code. The lines are drawn again at each change of the code, and what is on them with them.
 */
import type { RemovedLine } from "../../data/diff-fence.ts";
import { type Marker, type MarkType, resolveMarkers } from "../../data/fence.ts";
import { turnPieces } from "../../data/turns.ts";
import { turnMark } from "../code-text.ts";
import { createTranslator, resolveLanguage } from "../i18n.ts";
import type { CodeLines, Disposer, LinesContext } from "../model/feature.ts";
import { addDefaultSheet } from "../styles.ts";
import css from "./marks.css?raw";

/** The feature's side, as the lines see it. */
export interface MarksLinesSide {
  /** What the page declares now. */
  declared(): { markers: readonly Marker[]; removed: readonly RemovedLine[] };
  /** `draw` is called when the page declares something else; the function returned ends that. */
  mounted(draw: () => void): Disposer;
}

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

/** Wraps `from` to `to` of the text of `element`; what is given back unwraps it. */
function wrap(element: HTMLElement, from: number, to: number, type: MarkType): Disposer {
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
    const mark = document.createElement(type);
    mark.className = `pg-word-${type}`;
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
        if (element) undo.push(wrap(element, start, end, type));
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
