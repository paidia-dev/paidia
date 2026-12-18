/// <reference types="vite/client" />
/**
 * The `notes` feature's part on the `plain` and `none` rungs (docs/plan.md D96, D152): the notes
 * drawn on the lines of the browser's own field and of the static code, which `CodeLines` gives.
 * A chunk of its own, with no CodeMirror; `notes.editor.ts` draws them in the editor.
 *
 * - **A box** on `none` is an empty `<small class="pg-note" role="note">` after its line, its text in
 *   `aria-label` and `data-text`, drawn by the sheet as the static view draws it. On `plain` a line
 *   may not grow, so it is the first line of the text after the line's end (`data-pg-note`), and
 *   the field's description says the whole note with its line's number (`CodeLines.describe`).
 * - **A highlight** is a range of the CSS Custom Highlight API (`::highlight(pg-note)`): the lines'
 *   nodes stay as they are. A browser without the API draws none.
 * - **A hidden span** is `CodeLines.hide()` over its lines: the core keeps them hidden while the
 *   document is not foreign, and shows them from the first edit that reaches them (D152).
 *
 * The lines are drawn again at each change of the code: what is drawn on them is drawn again then,
 * once the model has told the feature of the change.
 */
import type { CodeLines, Disposer, LinesContext } from "../model/feature.ts";
import { addDefaultSheet } from "../styles.ts";
import css from "./notes.css?raw";
import type { NotesSide, PlacedNote } from "./notes.ts";

/** The highlight every playground's lines add their ranges to. */
const HIGHLIGHT = "pg-note";

/** The longest text a box says to a screen reader, on one line. */
const LABEL = 600;

/** A range over `from` to `to` of the text of `element`, or none past its text. */
function rangeIn(element: HTMLElement, from: number, to: number): Range | undefined {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let at = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.nodeValue?.length ?? 0;
    if (!started && from <= at + length) {
      range.setStart(node, from - at);
      started = true;
    }
    if (started && to <= at + length) {
      range.setEnd(node, to - at);
      return range;
    }
    at += length;
  }
  return undefined;
}

/** The shared highlight, made on first use; none where the browser lacks the API. */
function highlight(): Highlight | undefined {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return undefined;
  let found = CSS.highlights.get(HIGHLIGHT);
  if (!found) {
    found = new Highlight();
    CSS.highlights.set(HIGHLIGHT, found);
  }
  return found;
}

/** The lines a hidden span covers, from 0, both included. */
const hiddenLines = (n: PlacedNote): [number, number] => [n.start.line, n.end.line];

/** The part for one playground's feature: called with the lines of each field or static code shown. */
export function notesLines(side: NotesSide): (lines: CodeLines, context: LinesContext) => Disposer {
  return (lines, context) => {
    addDefaultSheet(css);
    let shown: Disposer[] = [];
    let ranges: Range[] = [];
    let boxes: HTMLElement[] = [];
    let said: Disposer[] = [];
    /** Takes away what was drawn on the lines: the boxes, the highlights and what was said. */
    const clear = () => {
      for (const unsay of said) unsay();
      said = [];
      for (const box of boxes) {
        if (box.localName === "small") box.remove();
        box.classList.remove("pg-noted");
        box.removeAttribute("data-pg-note");
      }
      boxes = [];
      const all = highlight();
      for (const range of ranges) all?.delete(range);
      ranges = [];
    };
    /** Draws the boxes and the highlights on the lines as they are now. */
    const paint = () => {
      clear();
      const elements = lines.elements();
      const all = highlight();
      for (const n of side.notes()) {
        const element = elements[n.start.line];
        if (!element) continue;
        if (n.kind === "highlight" && n.end.line === n.start.line && all) {
          const range = rangeIn(element, n.start.character, n.end.character);
          if (range) {
            all.add(range);
            ranges.push(range);
          }
        } else if ((n.kind === "hover" || n.kind === "completion") && n.text) {
          const label = n.text.replace(/\s+/g, " ").trim().slice(0, LABEL);
          said.push(lines.describe(n.start.line, label));
          if (context.rung === "plain") {
            // Two notes on one line share it, in order.
            const had = element.getAttribute("data-pg-note");
            const first = n.text.split("\n")[0] ?? "";
            element.classList.add("pg-noted");
            element.setAttribute("data-pg-note", had ? `${had}  ${first}` : first);
            boxes.push(element);
          } else {
            const box = document.createElement("small");
            box.className = `pg-note pg-note-${n.kind}`;
            box.setAttribute("role", "note");
            box.setAttribute("aria-label", label);
            box.setAttribute("data-text", n.text);
            element.append(box);
            boxes.push(box);
          }
        }
      }
    };
    /** Hides the hidden spans again, then draws: after the feature said the notes changed. */
    const draw = () => {
      for (const show of shown) show();
      shown = side
        .notes()
        .filter((n) => n.kind === "hidden")
        .map((n) => lines.hide(...hiddenLines(n)));
      paint();
    };
    // After the change that drew the lines again is told: the notes have followed it then.
    let gone = false;
    const offDraw = lines.onChange(() =>
      queueMicrotask(() => {
        if (!gone) paint();
      }),
    );
    const offSide = side.mounted(draw);
    draw();
    return () => {
      gone = true;
      offDraw();
      offSide();
      for (const show of shown) show();
      shown = [];
      clear();
    };
  };
}
