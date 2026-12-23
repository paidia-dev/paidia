/**
 * The `steps` feature's part of the editor on the `basic` and `full` rungs (docs/plan.md D95,
 * D138): the checked code, a bar beside the lines checked and the lines the worker is still
 * checking, Escape to leave stepping, and the lines in view told to the feature. A chunk of its
 * own, fetched only for a package that declares steps, checking or inspect.
 *
 * - **Checked.** The reader's code before the step position wears `pg-checked`, the token
 *   `--pg-checked`, and a solid bar beside its lines, so the tint is not the only cue (WCAG 1.4.1);
 *   a dotted outline in forced colours.
 * - **Checking.** A dashed bar beside the lines the worker is still checking. Both bars sit in a
 *   gutter with no width of its own: its cells sit in the code's padding, so a bar that comes or
 *   goes moves nothing (D106).
 * - **Keys.** The step keys are the controls' (`step`, `step-back`, `step-to`), pressed on every
 *   rung. Escape leaves stepping and keeps its meaning for the editor: Escape then Tab still
 *   leaves it (D61).
 */
import { type Extension, Facet, Prec, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  keymap,
  ViewPlugin,
} from "@codemirror/view";
import type { CodeRange } from "../../data/snapshot.ts";
import type { StepsApi } from "../features/steps.ts";
import type { EditorContext, FeatureHost } from "../model/feature.ts";
import { codeEndOf } from "./fixed.ts";
import { stepperSheet, stepsOf } from "./stepper-lines.ts";

/** A span of the editor's document, as offsets. */
interface Span {
  readonly from: number;
  readonly to: number;
}

/** Where the reader's code starts in the document: the part's context, which moves with the prefix. */
export const codeStart = Facet.define<number, number>({ combine: (values) => values[0] ?? 0 });

/** Sets the end of the checked code, an offset of the document (`null`: none). */
export const setChecked = StateEffect.define<number | null>();
/** Sets the spans the worker is still checking, offsets of the document. */
export const setChecking = StateEffect.define<readonly Span[]>();

const CHECKED = Decoration.mark({ class: "pg-checked" });

/** The end of the checked code in the document, and its mark; it moves with the reader's edits. */
export const checkedField = StateField.define<{ end: number | null; deco: DecorationSet }>({
  create: () => ({ end: null, deco: Decoration.none }),
  update(value, tr) {
    let end = value.end === null ? null : tr.changes.mapPos(value.end, -1);
    for (const effect of tr.effects) if (effect.is(setChecked)) end = effect.value;
    const moved = tr.startState.facet(codeStart) !== tr.state.facet(codeStart);
    if (end === value.end && !tr.docChanged && !moved) return value;
    const from = tr.state.facet(codeStart);
    const to = end === null ? from : Math.min(end, tr.newDoc.length);
    return { end, deco: to > from ? Decoration.set([CHECKED.range(from, to)]) : Decoration.none };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

/** The spans the worker is still checking, in the document; they move with the reader's edits. */
export const checkingField = StateField.define<readonly Span[]>({
  create: () => [],
  update(value, tr) {
    let next = tr.docChanged
      ? value.map((s) => ({ from: tr.changes.mapPos(s.from, 1), to: tr.changes.mapPos(s.to, -1) }))
      : value;
    for (const effect of tr.effects) if (effect.is(setChecking)) next = effect.value;
    return next;
  },
});

/** The bar beside a line: solid where it is checked, dashed where the worker is still checking. */
class Bar extends GutterMarker {
  readonly kind: "checked" | "checking";
  constructor(kind: "checked" | "checking") {
    super();
    this.kind = kind;
  }
  override eq(other: GutterMarker): boolean {
    return other instanceof Bar && other.kind === this.kind;
  }
  override toDOM(): HTMLElement {
    const bar = document.createElement("span");
    bar.className = `pg-${this.kind}-bar`;
    return bar;
  }
}
const CHECKED_BAR = new Bar("checked");
const CHECKING_BAR = new Bar("checking");

const stepGutter = gutter({
  class: "pg-checking-gutter",
  lineMarker(view, line) {
    for (const span of view.state.field(checkingField))
      if (span.from <= line.to && span.to >= line.from) return CHECKING_BAR;
    const end = view.state.field(checkedField).end;
    const start = view.state.facet(codeStart);
    return end !== null && line.to >= start && line.from < end ? CHECKED_BAR : null;
  },
  lineMarkerChange: (update) =>
    update.docChanged ||
    update.startState.facet(codeStart) !== update.state.facet(codeStart) ||
    update.transactions.some((tr) => tr.effects.some((e) => e.is(setChecking) || e.is(setChecked))),
  // The column has no width: its cells sit in the code's own padding, so nothing moves (D106).
  initialSpacer: () => CHECKING_BAR,
});

/** The ranges of the reader's code as spans of the document. */
const spans = (ranges: readonly CodeRange[], start: number): Span[] =>
  ranges.map((r) => ({ from: r.from + start, to: r.to + start }));

/**
 * The part for one playground: the same plugin for every context, so a move of the code's start
 * keeps what is drawn where the reader's edits moved it.
 */
export function stepperPart(
  host: FeatureHost,
  api: StepsApi,
): (context: EditorContext) => Extension {
  const stepping = host.model.select((s) => stepsOf(s).checked !== undefined);
  const plugin = ViewPlugin.define((view) => {
    stepperSheet();
    const start = () => view.state.facet(codeStart);
    const checked = host.model.select((s) => stepsOf(s).checked);
    const checking = host.model.select((s) => stepsOf(s).checking ?? []);
    let gone = false;
    const drawChecked = () => {
      if (gone) return;
      const range = checked.get();
      view.dispatch({ effects: setChecked.of(range ? range.to + start() : null) });
    };
    const drawChecking = () => {
      if (gone) return;
      view.dispatch({ effects: setChecking.of(spans(checking.get(), start())) });
    };
    const offChecked = checked.subscribe(drawChecked);
    const offChecking = checking.subscribe(drawChecking);
    /** The lines in view, as offsets of the reader's code, told when they changed. */
    let told = "";
    const tellView = () => {
      const first = view.visibleRanges[0];
      const last = view.visibleRanges.at(-1);
      if (!first || !last) return;
      const length = codeEndOf(view.state) - start();
      const from = Math.min(Math.max(0, first.from - start()), length);
      const to = Math.min(Math.max(from, last.to - start()), length);
      if (`${from}:${to}` === told) return;
      told = `${from}:${to}`;
      api.viewRange({ from, to });
    };
    // What was drawn before this editor existed; a plugin may not dispatch while it is made.
    queueMicrotask(() => {
      drawChecked();
      drawChecking();
      if (!gone) tellView();
    });
    return {
      update(update) {
        if (update.viewportChanged || update.docChanged) tellView();
      },
      destroy() {
        gone = true;
        offChecked();
        offChecking();
      },
    };
  });
  const leaveKey = Prec.high(
    keymap.of([
      {
        key: "Escape",
        run: () => {
          if (stepping.get()) api.leave();
          // Escape keeps its meaning for the editor (Escape then Tab leaves it, D61).
          return false;
        },
      },
    ]),
  );
  return (context) => [
    codeStart.of(context.codeStart),
    checkedField,
    checkingField,
    stepGutter,
    leaveKey,
    plugin,
  ];
}
