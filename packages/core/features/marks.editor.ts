/**
 * The `marks` feature's part of the editor (docs/plan.md D39, D52, D90, D138): the ranges the site
 * marks (`pg-marked`) and links (`pg-linked`), the page's markers, bands and deleted lines, the
 * problems a run names (the editor's own `editor/problems.ts` draws them, D169), and
 * where the pointer and the cursor are. The model extends it into every editor on the `basic` and `full` rungs,
 * after each remake and change of rung; `plain` draws none. The markers' own module
 * (`editor/markers.ts`) loads only when the page declares some.
 *
 * The feature keeps what is marked; this module draws it. A mounted editor registers its drawer
 * with the feature, so the feature holds functions and never the editor.
 */
import { Compartment, type Extension, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { Diagnostic, Position, Range } from "../../protocol/index.ts";
import type { EditorDecorations } from "../editor.ts";
import { codeReader, offsetOf, positionAt } from "../editor/code.ts";
import type { createMarks } from "../editor/markers.ts";
import { giveProblems, problemOf } from "../editor/problems.ts";
import { createTranslator, resolveLanguage } from "../i18n.ts";
import type { EditorContext } from "../model/feature.ts";
import type { RangesKey } from "./marks.lines.ts";

/** What a mounted editor draws for the feature: ranges in the document's positions. */
export interface MarksDrawer {
  mark(ranges: readonly Range[], scroll: boolean): void;
  link(ranges: readonly Range[], scroll: boolean): void;
  /** Each part given replaces what is drawn of its kind; `null` takes them all away. */
  decorate(decorations: EditorDecorations | null): void;
  /** The problems output `output` names now, in place of those it named before; `foreign` as `Problem`'s. */
  problems(output: string, found: readonly Diagnostic[], foreign: () => boolean): void;
}

/** The feature's side, as an editor sees it. */
export interface MarksSide {
  /**
   * What an editor draws as it mounts: the marked and linked ranges, to the first of which it scrolls, if to
   * any, and the page's decorations (none when it declares none).
   */
  initial(): {
    marked: readonly Range[];
    linked: readonly Range[];
    scroll: RangesKey | undefined;
    decorations: EditorDecorations | null;
  };
  /** An editor that draws the marks mounted; the function returned is called when it goes. */
  mounted(drawer: MarksDrawer): () => void;
  /** The pointer is over this position of the document, or left the editor (`null`). */
  hover(position: Position | null): void;
  /** The reader is at this position, with the pointer or the cursor, or at none (`null`). */
  point(position: Position | null): void;
}

/** The markers' module: a chunk of its own, loaded the first time a page's decorations are drawn. */
const MARKERS = { load: () => import("../editor/markers.ts").then((m) => m.createMarks) };

/** A layer of marks over document ranges, replaced as a whole by its effect. */
function markLayer(className: string) {
  const set = StateEffect.define<{ from: number; to: number }[]>();
  const mark = Decoration.mark({ class: className });
  const field = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(marks, tr) {
      let next = marks.map(tr.changes);
      for (const effect of tr.effects)
        if (effect.is(set))
          next = Decoration.set(
            effect.value.filter((r) => r.to > r.from).map((r) => mark.range(r.from, r.to)),
            true,
          );
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return { set, field };
}

/** Ranges an output links to while it is hovered (D39). */
const linked = markLayer("pg-linked");
/** Ranges the page marks until it changes them (D52). */
const marked = markLayer("pg-marked");

/** Replaces a mark layer's ranges; scrolls the first into view without taking focus. */
function setMarks(
  view: EditorView,
  set: typeof linked.set,
  ranges: readonly Range[],
  scroll: boolean,
): void {
  const doc = view.state.doc;
  const marks = ranges
    .map((r) => ({ from: offsetOf(doc, r.start), to: offsetOf(doc, r.end) }))
    .map((r) => (r.from <= r.to ? r : { from: r.to, to: r.from }));
  const first = marks[0];
  view.dispatch({
    effects: [
      set.of(marks),
      ...(scroll && first ? [EditorView.scrollIntoView(first.from, { y: "nearest" })] : []),
    ],
  });
}

/**
 * The part for one playground's feature: the same plugin for every context, so a change of rung keeps
 * what is drawn where the reader's edits moved it.
 */
export function marksPart(side: MarksSide): (context: EditorContext) => Extension {
  const marking = new Compartment();
  const plugin = ViewPlugin.define(
    (view) => {
      let markers: ReturnType<typeof createMarks> | undefined;
      let drawn: EditorDecorations | null = null;
      let gone = false;
      const decorate = (decorations: EditorDecorations | null): void => {
        drawn = decorations;
        if (!decorations && !markers) return;
        void MARKERS.load().then(
          (create) => {
            if (gone) return;
            markers ??= create({
              view,
              slot: marking,
              t: (key) => createTranslator(resolveLanguage(view.dom))(key),
            });
            markers.draw(drawn);
          },
          (error: unknown) => console.error("the code is shown without its marks:", error),
        );
      };
      /**
       * Tells where the cursor is while the editor has the focus, after a word that it is still on: not at once, as
       * an update may be under way.
       */
      const cursor = () =>
        queueMicrotask(() => {
          if (gone) return;
          const { state } = view;
          const { head } = state.selection.main;
          const at = state.wordAt(head)?.to === head ? head - 1 : head;
          side.point(view.hasFocus ? positionAt(state.doc, at) : null);
        });
      cursor();
      const off = side.mounted({
        mark: (ranges, scroll) => setMarks(view, marked.set, ranges, scroll),
        link: (ranges, scroll) => setMarks(view, linked.set, ranges, scroll),
        decorate,
        // The feature may tell of a result while the editor updates.
        problems: (output, found, foreign) =>
          queueMicrotask(() => {
            if (gone) return;
            const { doc } = view.state;
            const problems = found.map((d) =>
              problemOf(d, offsetOf(doc, d.range.start), offsetOf(doc, d.range.end), foreign),
            );
            view.dispatch({ effects: giveProblems.of({ by: output, problems }) });
          }),
      });
      // What was marked or linked before this editor existed; a plugin may not dispatch while it is made.
      queueMicrotask(() => {
        if (gone) return;
        const { marked: ranges, linked: links, scroll, decorations } = side.initial();
        if (ranges.length > 0) setMarks(view, marked.set, ranges, scroll === "marked");
        if (links.length > 0) setMarks(view, linked.set, links, scroll === "linked");
        decorate(decorations);
      });
      return {
        cursor,
        update(update: ViewUpdate) {
          if (update.selectionSet || update.focusChanged) cursor();
        },
        destroy: () => {
          gone = true;
          off();
        },
      };
    },
    {
      eventHandlers: {
        mousemove(event, view) {
          const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
          const place = at === null ? null : positionAt(view.state.doc, at);
          side.hover(place);
          side.point(place);
        },
        mouseleave() {
          side.hover(null);
          this.cursor();
        },
      },
    },
  );
  return (context) => [
    codeReader.of(context.readersCode),
    marked.field,
    linked.field,
    marking.of([]),
    plugin,
  ];
}
