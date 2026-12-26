/**
 * The closing brackets and quotes that an accepted snippet brought (docs/plan.md D207): typed at the
 * cursor, one is typed over and not doubled, once, as CodeMirror's `closeBrackets` does with those it put
 * in itself. Its record of them is not open to others, so this one stands beside it.
 *
 * What closes is what closes itself in the language (`closeBrackets` of its language data), and only the
 * partner of what the snippet opens. They count while the cursor is in the snippet.
 */
import { type EditorState, MapMode, Prec, StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** A snippet in the document, and where its closing characters are. */
interface Brought {
  readonly from: number;
  readonly to: number;
  readonly closers: readonly number[];
}

const add = StateEffect.define<Brought>();

const field = StateField.define<readonly Brought[]>({
  create: () => [],
  update(before, tr) {
    let all = before;
    if (tr.docChanged)
      all = all.map(({ from, to, closers }) => ({
        from: tr.changes.mapPos(from, -1),
        to: tr.changes.mapPos(to, 1),
        closers: closers
          .map((at) => tr.changes.mapPos(at, 1, MapMode.TrackAfter))
          .filter((at) => at !== null),
      }));
    for (const e of tr.effects) if (e.is(add)) all = [...all, e.value];
    const { head } = tr.newSelection.main;
    const left = all.filter(
      ({ from, to, closers }) => closers.length && from <= head && head <= to,
    );
    return left.length === before.length && !tr.docChanged ? before : left;
  },
});

/** Each text that closes itself in the language at `pos`, with what closes it. */
function pairsAt(state: EditorState, pos: number): (readonly [string, string])[] {
  const [data] = state.languageDataAt<{ brackets?: readonly string[] }>("closeBrackets", pos);
  const opening = data?.brackets ?? ["(", "[", "{", "'", '"'];
  // The longest first: `"""` is no three quotes.
  return [...opening].sort((a, b) => b.length - a.length).map((open) => [open, closing(open)]);
}

const PAIRS = "()[]{}<>«»»«［］｛｝";
/** What closes `open`, as `closeBrackets` has it. */
function closing(open: string): string {
  const at = PAIRS.indexOf(open);
  if (open.length === 1 && at % 2 === 0) return PAIRS.charAt(at + 1);
  return open < "\x80" ? open : String.fromCodePoint((open.codePointAt(0) as number) + 1);
}

/** Where in `text` a character closes what `text` opens. */
function closersIn(text: string, pairs: readonly (readonly [string, string])[]): number[] {
  const found: number[] = [];
  const open: string[] = [];
  for (let i = 0; i < text.length; ) {
    const closed = pairs.find(([, close]) => text.startsWith(close, i) && open.includes(close));
    const opened = closed ?? pairs.find(([start]) => text.startsWith(start, i));
    if (closed) {
      open.length = open.lastIndexOf(closed[1]);
      for (let n = 0; n < closed[1].length; n++) found.push(i + n);
    } else if (opened) open.push(opened[1]);
    i += opened ? opened[closed ? 1 : 0].length : 1;
  }
  return found;
}

/** What a completion's transaction says of `text`, a snippet's, at `start` after its changes. */
export function brings(state: EditorState, start: number, text: string): StateEffect<unknown>[] {
  const closers = closersIn(text, pairsAt(state, state.selection.main.head));
  if (closers.length === 0) return [];
  return [
    add.of({ from: start, to: start + text.length, closers: closers.map((at) => at + start) }),
  ];
}

/** The transaction that types `text` over the same character at the cursor, where a snippet brought it. */
export function typedOver(state: EditorState, text: string) {
  const { empty, head } = state.selection.main;
  const at = head + text.length;
  const here = state.field(field, false)?.some(({ closers }) => closers.includes(head));
  if (state.readOnly || !empty || !here || state.sliceDoc(head, at) !== text) return undefined;
  // The character is put in again, as `closeBrackets` does: replaced, it is no longer the snippet's.
  return state.update({
    changes: { from: head, to: at, insert: text },
    selection: { anchor: at },
    scrollIntoView: true,
    userEvent: "input.type",
  });
}

export const broughtExtension = [
  field,
  // Before `closeBrackets`, which would take a quote for an opening one.
  Prec.high(
    EditorView.inputHandler.of((view, from, to, text) => {
      const { main } = view.state.selection;
      if (view.composing || from !== main.from || to !== main.to) return false;
      const over = typedOver(view.state, text);
      if (over) view.dispatch(over);
      return over !== undefined;
    }),
  ),
];
