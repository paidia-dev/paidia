/**
 * The places where the reader goes on in what a completion put in (LSP's snippets, docs/plan.md D207):
 * Tab goes to the next one and selects its text, Shift+Tab to the one before.
 *
 * - They stand until the reader is at the last one, is in none of them, or presses Escape. Then Tab
 *   indents again. Escape keeps its meaning for the editor: Escape, then Tab, leaves it (D61).
 * - What the reader makes of a place goes into the others of its number in the same step. An edit that
 *   sets no cursor is not theirs (the page's, somebody else's, Reset) and is not repeated.
 * - A completion accepted in a place adds its own places, before the next one.
 *
 * Fields of its own, not CodeMirror's `snippet()`: that one makes its own transaction, so an import would
 * be a second step to undo; it reads no place inside another; and it takes a cursor for each repeated
 * place, where this editor has one.
 */
import { startCompletion } from "@codemirror/autocomplete";
import { invertedEffects } from "@codemirror/commands";
import {
  type ChangeDesc,
  ChangeSet,
  EditorSelection,
  EditorState,
  type Extension,
  MapMode,
  Prec,
  type SelectionRange,
  StateEffect,
  StateField,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType } from "@codemirror/view";
import { MAX_REPEATED, type Place, type Span } from "../queries/snippet.ts";

/** The places that stand, at their offsets in the document, and the one the reader is at: never the last. */
interface Standing {
  readonly places: readonly Place[];
  readonly active: number;
}

/** The longest text of a place that is said (screen readers). */
const MAX_SAID = 100;

const leadOf = (place: Place | undefined) => (place as Place).spans[0];
/** `outer` is `inner` or around it. */
const holds = (outer: Span, inner: Span) => outer.open <= inner.open && inner.close <= outer.close;
/** `place` with each of its pieces as `to` makes it. */
const each = (place: Place, to: (span: Span) => Span): Place => ({
  ...place,
  spans: place.spans.map(to) as [Span, ...Span[]],
});
/** Those of `all` that are there. */
const only = <T>(all: readonly (T | undefined)[]) => all.filter((one) => one !== undefined);

/** Whether `changes` touch what is in `span`. */
function touched(changes: ChangeDesc, span: Span): boolean {
  let hit = false;
  changes.iterChangedRanges((from, to) => {
    hit ||= from < span.to && to > span.from;
  });
  return hit;
}

/**
 * `standing` after `changes`: the place the reader is at grows with what goes in at its ends, and those
 * around it. A place whose end is deleted is gone, and a repeated piece that was changed is one no more.
 */
function mapped({ places, active }: Standing, changes: ChangeDesc): Standing | null {
  const { open } = leadOf(places[active]);
  const at = (offset: number, order: number) =>
    changes.mapPos(offset, order <= open ? -1 : 1, MapMode.TrackDel);
  const moved = (span: Span): Span | undefined => {
    const from = at(span.from, span.open);
    const to = at(span.to, span.close);
    return from === null || to === null ? undefined : { ...span, from, to };
  };
  const all = places.map((place): Place | undefined => {
    const [lead, ...others] = place.spans;
    const first = moved(lead);
    if (!first) return undefined;
    const rest = others.map((span) => (touched(changes, span) ? undefined : moved(span)));
    return { ...place, spans: [first, ...only(rest)] };
  });
  return all[active] ? settled(only(all), only(all.slice(0, active)).length) : null;
}

/** The reader at a place; null at the last, and where all are one point: there is nowhere to go on. */
function settled(places: readonly Place[], active: number): Standing | null {
  const point = leadOf(places[0]).from;
  const going =
    active < places.length - 1 &&
    places.some((place) => leadOf(place).from !== point || leadOf(place).to !== point);
  return going ? { places, active } : null;
}

/** The reader's cursor or selection goes to `range`: the place that has it is theirs, the smallest one. */
function withSelection(standing: Standing, { from, to }: SelectionRange): Standing | null {
  const has = (place: Place | undefined) => leadOf(place).from <= from && to <= leadOf(place).to;
  if (has(standing.places[standing.active])) return standing;
  const length = (place: Place) => leadOf(place).to - leadOf(place).from;
  const [smallest] = standing.places.filter(has).sort((a, b) => length(a) - length(b));
  return smallest ? settled(standing.places, standing.places.indexOf(smallest)) : null;
}

/** An effect's places after more changes. CodeMirror maps the last ones made through an empty set, of the text before. */
const withChanges = (places: Standing | null, changes: ChangeDesc) =>
  places && !changes.empty ? mapped(places, changes) : places;
/** Sets the places, at their offsets after the transaction's changes; null ends them. */
const set = StateEffect.define<Standing | null>({ map: withChanges });
/** Undo and redo: the places as they were, if any stand. */
const restore = StateEffect.define<Standing | null>({ map: withChanges });

const field = StateField.define<Standing | null>({
  create: () => null,
  update(before, tr) {
    let value = before;
    let given = false;
    for (const e of tr.effects) {
      if (e.is(set) || (e.is(restore) && before)) {
        value = e.value;
        given = true;
      }
    }
    if (value && !given && tr.docChanged) value = mapped(value, tr.changes);
    if (value && !tr.effects.some((e) => e.is(set)))
      value = withSelection(value, tr.newSelection.main);
    // A filter may have refused the changes that the offsets count on.
    const end = tr.newDoc.length;
    return value?.places.some(({ spans }) => spans.some(({ to }) => to > end)) ? null : value;
  },
});

/** The places that stand; none where nobody may type. */
export const standing = (state: EditorState): Standing | null =>
  state.readOnly ? null : (state.field(field, false) ?? null);

/**
 * What gives the other pieces of an edited place its text, in the document `doc` where `now` stands. A
 * place that has one of them in it is edited too. More text than a snippet may repeat ends the places.
 */
function repeated(now: Standing, doc: Text): TransactionSpec | undefined {
  let { places } = now;
  let text = doc;
  let changes = ChangeSet.empty(doc.length);
  const edited = new Set<number>();
  places.forEach((place, i) => {
    if (holds(leadOf(place), leadOf(places[now.active]))) edited.add(i);
  });
  // None repeats itself, so each round settles one place at least.
  for (let round = 0, more = true; more && round <= places.length; round++) {
    more = false;
    for (const i of edited) {
      const [lead, ...others] = (places[i] as Place).spans;
      const insert = text.slice(lead.from, lead.to);
      const old = others.filter(({ from, to }) => !text.slice(from, to).eq(insert));
      if (old.length === 0) continue;
      if (insert.length * others.length > MAX_REPEATED) return { effects: set.of(null) };
      const step = ChangeSet.of(
        old.map(({ from, to }) => ({ from, to, insert })),
        text.length,
      );
      /** Where the end `order` of a piece is then: behind every new text that starts before it. */
      const at = (offset: number, order: number) =>
        old.reduce(
          (sum, { from, to, open }) => (open < order ? sum + insert.length - (to - from) : sum),
          offset,
        );
      places = places.map((place) =>
        each(place, (span) => ({
          ...span,
          from: at(span.from, span.open),
          to: at(span.to, span.close),
        })),
      );
      text = step.apply(text);
      changes = changes.compose(step);
      places.forEach((place, j) => {
        if (old.some((span) => holds(leadOf(place), span))) edited.add(j);
      });
      more = true;
    }
  }
  if (changes.empty) return undefined;
  return { changes, effects: set.of({ ...now, places }), sequential: true };
}

/** What is said of a place (screen readers): which of how many, and its text. */
const said = ({ places, active }: Standing, doc: Text) => {
  const { from, to } = leadOf(places[active]);
  const text = doc.sliceString(from, Math.min(to, from + MAX_SAID));
  return EditorView.announce.of(`${active + 1}/${places.length} ${text}`.trimEnd());
};

/**
 * What a completion's transaction has beside its `changes`, for an item with `places`, whose text starts
 * at `start` after them: the first place selected, and the places. Those that stand go on after its own.
 */
export function begun(
  state: EditorState,
  changes: ChangeSet,
  start: number,
  places: readonly Place[],
): { selection: { anchor: number; head: number }; effects: StateEffect<unknown>[] } {
  const own = places.map((place) =>
    each(place, (span) => ({ ...span, from: span.from + start, to: span.to + start })),
  );
  const { from, to } = leadOf(own[0]);
  const selection = { anchor: from, head: to };
  let now = settled(own, 0);
  const before = standing(state);
  const around = before && mapped(before, changes);
  const lead = around && leadOf(around.places[around.active]);
  if (around && lead && lead.from <= start && to <= lead.to) {
    // Its places are the only ones in the reader's: their order goes between that one's ends.
    const orders = own.flatMap(({ spans }) => spans.map(({ close }) => close + 1));
    const later = (order: number) => (order > lead.open ? order + Math.max(...orders) : order);
    const others = around.places.map((place): Place | undefined => {
      const [first, ...rest] = place.spans;
      if (first !== lead && holds(lead, first)) return undefined;
      const spans: Place["spans"] = [first, ...rest.filter((span) => !holds(lead, span))];
      return each({ ...place, spans }, (span) => ({
        ...span,
        open: later(span.open),
        close: later(span.close),
      }));
    });
    const inner = own.map((place) =>
      each(place, (span) => ({
        ...span,
        open: span.open + lead.open + 1,
        close: span.close + lead.open + 1,
      })),
    );
    const first = only(others.slice(0, around.active + 1));
    now = settled([...first, ...inner, ...only(others.slice(around.active + 1))], first.length);
  }
  const effects = now ? [set.of(now), said(now, changes.apply(state.doc))] : [];
  return { selection, effects };
}

/** The texts to choose from at the place the reader is at, and where that is. */
export function choicesHere(
  state: EditorState,
): { from: number; to: number; choices: readonly string[] } | undefined {
  const now = standing(state);
  const place = now?.places[now.active];
  return place?.choices ? { ...leadOf(place), choices: place.choices } : undefined;
}

/** Opens the list of what can be chosen, if the reader is at a place that has one. */
export function offerChoices(view: EditorView): void {
  if (choicesHere(view.state)) startCompletion(view);
}

/** Goes `by` places on; not taken where none stand, nor before the first. */
const goBy = (by: 1 | -1) => (view: EditorView) => {
  const now = standing(view.state);
  const next = now && { ...now, active: now.active + by };
  if (!next || next.active < 0) return false;
  const { from, to } = leadOf(next.places[next.active]);
  view.dispatch({
    selection: EditorSelection.single(from, to),
    effects: [set.of(settled(next.places, next.active)), said(next, view.state.doc)],
    scrollIntoView: true,
    userEvent: "select",
  });
  offerChoices(view);
  return true;
};

/** A line under a place, which takes its text no contrast. Here, as only an editor with a server has places. */
const LINE = "1px dotted var(--pg-accent, var(--pgd-accent, currentColor))";
const LOOK = EditorView.baseTheme({
  ".pg-goes-on": { borderBlockEnd: LINE },
  ".pg-goes-on-empty": {
    display: "inline-block",
    blockSize: "1em",
    verticalAlign: "text-bottom",
    borderInlineStart: LINE,
    marginInlineEnd: "-1px",
  },
});

class EmptyPlace extends WidgetType {
  override eq() {
    return true;
  }
  override toDOM() {
    const dom = document.createElement("span");
    dom.className = "pg-goes-on-empty";
    return dom;
  }
  override ignoreEvent() {
    return false;
  }
}
const mark = Decoration.mark({ class: "pg-goes-on" });
const empty = Decoration.widget({ widget: new EmptyPlace(), side: 1 });

export const placesExtension: Extension = [
  field,
  LOOK,
  EditorView.decorations.compute([field, EditorState.readOnly], (state) =>
    Decoration.set(
      (standing(state)?.places ?? []).flatMap(({ spans }) =>
        spans.map(({ from, to }) => (from === to ? empty.range(from) : mark.range(from, to))),
      ),
      true,
    ),
  ),
  invertedEffects.of((tr) => {
    if (!tr.docChanged) return [];
    const before = tr.startState.field(field, false) ?? null;
    return before || tr.effects.some((e) => e.is(set)) ? [restore.of(before)] : [];
  }),
  // After the filters that refuse a change: it sees what is left of it.
  Prec.highest(
    EditorState.transactionFilter.of((tr) => {
      const before = standing(tr.startState);
      if (!before || !tr.docChanged || !tr.selection) return tr;
      const given = tr.effects.findLast((e) => e.is(set))?.value as Standing | null | undefined;
      const now = given === undefined ? mapped(before, tr.changes) : given;
      const spec = now && repeated(now, tr.newDoc);
      return spec ? [tr, spec] : tr;
    }),
  ),
  // Before the editor's own keys.
  Prec.highest(
    keymap.of([
      { key: "Tab", run: goBy(1), shift: goBy(-1) },
      {
        key: "Escape",
        run: (view) => {
          // Not taken: the next Tab leaves the editor (D61). An open list or signature took it before.
          if (standing(view.state)) view.dispatch({ effects: set.of(null) });
          return false;
        },
      },
    ]),
  ),
];
