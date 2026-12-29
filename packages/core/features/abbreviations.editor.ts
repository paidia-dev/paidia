/**
 * The `abbreviations` feature's part of the editor (docs/plan.md D260): a symbol for the name that the
 * reader types after the leader (`\to` for `→`).
 *
 * - **A name is open** from the leader, typed outside a string, to the cursor, while some name goes on that
 *   way. It is underlined, and a list shows the symbols with their names. It ends when the reader moves
 *   away, presses Escape or types what is in no name. Ctrl+Space after a word finds the symbols by their titles.
 * - **The symbol takes its place** as soon as no longer name begins with it (`\alpha`), or with the next
 *   character that is part of none, which stays (`\to `). Tab and Enter take the list's choice.
 * - **A step of its own to undo,** which gives back the text as it was typed; nothing replaces it again.
 * - **An input method is left alone:** the symbol waits until what it composes is done, which on a phone's
 *   keyboard is the word.
 */
import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  type Completion,
  type CompletionResult,
  type CompletionSource,
  currentCompletions,
  pickedCompletion,
  selectedCompletion,
  selectedCompletionIndex,
  setSelectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import {
  Annotation,
  EditorState,
  type Extension,
  MapMode,
  Prec,
  StateEffect,
  StateField,
  type Text,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, ViewPlugin } from "@codemirror/view";
import { abbreviationOf, type AbbreviationsFile } from "../../protocol/index.ts";
import { hoverWords } from "../editor.ts";
import { namesSymbol } from "../editor/typing.ts";
import type { EditorContext } from "../model/feature.ts";
import { LITERAL } from "../token-roles.ts";

/** A name of the table, and its symbol: what stands before the cursor then, and after it. */
interface Entry {
  readonly name: string;
  readonly before: string;
  readonly after: string;
  readonly title: string;
  readonly completion: Completion;
}

/** Offsets of the document: the leader's, and the name's end. */
interface Span {
  readonly from: number;
  readonly to: number;
}

interface Typing {
  /** The name that the reader is typing: up to the cursor. */
  readonly open?: Span;
  /** A whole name, to be replaced: what the reader typed after it goes up to `end`. */
  readonly done?: Span & { readonly end: number; readonly entry: Entry };
}

const NOTHING: Typing = {};
/** Escape: the name stays as it was typed. */
const leave = StateEffect.define<null>();
/** The reader moves in the list. */
const moves = Annotation.define<true>();
/** The keys that move there, and which way. */
const WAYS: Readonly<Record<string, 1 | -1>> = {
  ArrowDown: 1,
  PageDown: 1,
  ArrowUp: -1,
  PageUp: -1,
};

/** What the syntax tree calls a string. */
const STRING = /\bpg-t-string/;
/**
 * Whether the leader at `at` stands in a string, where it is the language's own (`"\n"`). Where nothing
 * follows it a grammar may call it something else: then what is before it tells, if it is not closed. A number
 * before it is a literal too, but opens nothing.
 */
function inString(state: EditorState, at: number): boolean {
  const tree = syntaxTree(state);
  const here = tree.resolveInner(at, 1).name;
  if (STRING.test(here) || here.includes(LITERAL)) return true;
  const { name, from } = tree.resolveInner(at, -1);
  const before = state.sliceDoc(from, at);
  const opens = STRING.test(name) || (name.includes(LITERAL) && /^\p{L}*["'`]/u.test(before));
  return opens && !/.["'`]$/s.test(before);
}
/** A name as the reader sees it: a space has a sign. */
const shown = (name: string) => name.replace(" ", "␣");
/** What a keyboard has needs no telling. */
const TYPED = /^[ -~]*$/;

const LOOK = EditorView.baseTheme({
  ".pg-symbol-name": {
    borderBlockEnd: "1px dotted var(--pg-accent, var(--pgd-accent, currentColor))",
  },
});
const underline = Decoration.mark({ class: "pg-symbol-name" });

/** The names of a table as the editor asks them. */
export function abbreviations(table: AbbreviationsFile, leader: string) {
  const entries = Object.entries(table).map(([name, value]): Entry => {
    const { symbol, title } = abbreviationOf(value);
    const [before = "", after = ""] = symbol.split("$0");
    const entry: Entry = {
      name,
      before,
      after,
      title,
      completion: {
        label: before + after,
        detail: `${leader}${shown(name)} ${title}`.trimEnd(),
        apply: (view, completion, from, to) =>
          view.dispatch(
            put(view.state, { from, to, end: to, entry }, pickedCompletion.of(completion)),
          ),
      },
    };
    return entry;
  });
  const longest = Math.max(0, ...entries.map(({ name }) => name.length));

  /** The names that go on from `typed`: the closest first, all of them as the table has them. */
  const from = (typed: string): Entry[] =>
    typed === ""
      ? entries
      : entries
          .filter(({ name }) => name.startsWith(typed))
          .sort((a, b) => a.name.length - b.name.length);
  /** What stands between the leader at `at` and `head`, if a name goes on from it. */
  const nameAt = (doc: Text, at: number, head: number): string | undefined => {
    const start = at + leader.length;
    if (head < start || head - start > longest) return undefined;
    const typed = doc.sliceString(start, head);
    return entries.some(({ name }) => name.startsWith(typed)) ? typed : undefined;
  };
  /** The leader before `head`, not before `first`, that a name goes on from. */
  const leaderBefore = (doc: Text, head: number, first: number): number | undefined => {
    const start = Math.max(first, head - longest - leader.length);
    const text = doc.sliceString(start, head);
    for (let i = text.indexOf(leader); i >= 0; i = text.indexOf(leader, i + 1))
      if (nameAt(doc, start + i, head) !== undefined) return start + i;
    return undefined;
  };

  const next = (now: Typing, tr: Transaction): Typing => {
    if (tr.effects.some((effect) => effect.is(leave))) return NOTHING;
    if (!tr.docChanged && !tr.selection) return now;
    const { changes, newDoc: doc } = tr;
    const { ranges, main } = tr.newSelection;
    const { head } = main;
    const empty = ranges.length === 1 && main.empty;
    const typed = tr.isUserEvent("input.type");
    const place = (at: number) => changes.mapPos(at, 1, MapMode.TrackAfter);
    let { done } = now;
    if (done) {
      const from = place(done.from);
      const [to, end] = [changes.mapPos(done.to, -1), changes.mapPos(done.end, 1)];
      done = from === null ? undefined : { ...done, from, to, end };
    }
    let open: Span | undefined;
    const was = now.open;
    const start = was && empty ? place(was.from) : null;
    if (was && start !== null && (tr.docChanged || head === was.to)) {
      if (nameAt(doc, start, head) !== undefined) open = { from: start, to: head };
      else if (typed) {
        const name = nameAt(tr.startState.doc, was.from, was.to);
        const entry = entries.find((one) => one.name === name);
        const [to, end] = [changes.mapPos(was.to, -1), changes.mapPos(was.to, 1)];
        if (entry) done = { from: start, to, end, entry };
      }
    }
    if (typed && empty && !open) {
      let first = head;
      changes.iterChangedRanges((_from, _to, fromB) => {
        first = Math.min(first, fromB);
      });
      const at = leaderBefore(doc, head, first);
      if (at !== undefined && !inString(tr.state, at)) open = { from: at, to: head };
    }
    if (typed && open) {
      const name = nameAt(doc, open.from, open.to) as string;
      const [entry, longer] = from(name);
      if (entry?.name === name && !longer) return { done: { ...open, end: open.to, entry } };
    }
    return { ...(open && { open }), ...(done && { done }) };
  };
  const typing = StateField.define<Typing>({
    create: () => NOTHING,
    update: next,
    provide: (field) =>
      EditorView.decorations.from(field, ({ open }) =>
        open ? Decoration.set(underline.range(open.from, open.to)) : Decoration.none,
      ),
  });

  /** The symbol in place of its name: a step of its own to undo, and said to a screen reader. */
  const put = (
    { selection }: EditorState,
    { from, to, end, entry: { before, after } }: NonNullable<Typing["done"]>,
    ...annotations: Annotation<unknown>[]
  ): TransactionSpec => ({
    changes: [
      { from, to, insert: before },
      { from: end, insert: after },
    ],
    // The cursor may be elsewhere once an input method is done.
    ...(end === to &&
      selection.main.head === to && {
        selection: { anchor: from + before.length },
        scrollIntoView: true,
      }),
    effects: EditorView.announce.of(before + after),
    annotations: [isolateHistory.of("full"), ...annotations],
    userEvent: "input.complete",
  });
  /** What puts in the symbol of a name that is whole; none while there is none. */
  const settled = (state: EditorState): TransactionSpec | undefined => {
    const { done } = state.field(typing);
    if (!done) return undefined;
    const same = state.sliceDoc(done.from, done.to) === leader + done.entry.name;
    return same && !state.readOnly ? put(state, done) : { effects: leave.of(null) };
  };

  /** The word of a title that the reader has begun before `pos`, from two letters on, and the symbols that have it. */
  const called = (doc: Text, pos: number): { from: number; entries: Entry[] } | undefined => {
    const word = /\p{L}{2,}$/u.exec(doc.sliceString(Math.max(0, pos - 100), pos))?.[0];
    if (word === undefined) return undefined;
    const begins = word.toLowerCase();
    const found = entries.filter(({ title }) =>
      title
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .some((one) => one.startsWith(begins)),
    );
    return found.length > 0 ? { from: pos - word.length, entries: found } : undefined;
  };
  /**
   * The list for the open name, and, where the reader asks for it, for any leader before the cursor or for the
   * word there.
   */
  const list = (state: EditorState, pos: number, asked: boolean): CompletionResult | null => {
    const { open } = state.field(typing);
    const at = open?.from ?? (asked ? leaderBefore(state.doc, pos, 0) : undefined);
    const name = at === undefined ? undefined : nameAt(state.doc, at, pos);
    const found =
      at !== undefined && name !== undefined
        ? { from: at, entries: from(name) }
        : asked
          ? called(state.doc, pos)
          : undefined;
    return found
      ? {
          from: found.from,
          options: found.entries.map(({ completion }) => completion),
          filter: false,
          update: (_result, _from, _to, now) => list(now.state, now.pos, asked),
        }
      : null;
  };

  /** By each piece of a symbol that a keyboard has not: how the symbol is typed. */
  const names = new Map<string, string[]>();
  for (const { name, before, after } of entries)
    for (const piece of [before, after])
      if (!TYPED.test(piece)) names.set(piece, [...(names.get(piece) ?? []), leader + shown(name)]);
  /** The longest symbol of the table over the character at `at`, and how it is typed. */
  const symbolAt = (state: EditorState, at: number): (Span & { text: string }) | undefined => {
    const line = state.doc.lineAt(at);
    const offset = at - line.from;
    let found: (Span & { text: string }) | undefined;
    for (const [piece, typed] of names) {
      const start = line.text.indexOf(piece, Math.max(0, offset - piece.length + 1));
      if (start < 0 || start > offset || (found && piece.length <= found.to - found.from)) continue;
      const from = line.from + start;
      found = { from, to: from + piece.length, text: `${piece} ${typed.join(" ")}` };
    }
    return found;
  };

  /** Nothing is chosen in the list of the leader alone until the reader moves in it: Enter may be the end of the line. */
  const unchosen = EditorState.transactionExtender.of((tr) => {
    const { open } = tr.startState.field(typing);
    if (!open || tr.annotation(moves)) return null;
    const at = tr.changes.mapPos(open.from, 1);
    const alone = tr.newDoc.sliceString(at, tr.newSelection.main.head) === leader;
    // Each source that answers makes the list again, with its first one chosen if none was.
    const none = tr.docChanged || selectedCompletionIndex(tr.startState) === null;
    return alone && none ? { effects: setSelectedCompletion(-1) } : null;
  });

  return {
    typing,
    unchosen,
    settled,
    list,
    symbolAt,
    first: (name: string) => from(name)[0],
    entryOf: (chosen: Completion) => entries.find(({ completion }) => completion === chosen),
    nameAt,
    put,
  };
}

/** The part for one table: the same names for every editor and context. */
export function abbreviationsPart(
  table: AbbreviationsFile,
  leader = "\\",
): (context: EditorContext) => Extension {
  const { typing, unchosen, settled, list, symbolAt, first, entryOf, nameAt, put } = abbreviations(
    table,
    leader,
  );
  const replaces = ViewPlugin.define(
    (view) => {
      const replace = () => {
        const spec = view.composing ? undefined : settled(view.state);
        if (!spec) return;
        view.dispatch(spec);
        // The leader of the next name ended this one (`\to\`): the change took away the list that was to open.
        if (view.state.field(typing).open) startCompletion(view);
      };
      return {
        update: ({ state }) => {
          if (state.field(typing).done) queueMicrotask(replace);
        },
        replace,
      };
    },
    {
      eventObservers: {
        // After the browser is done with it.
        compositionend() {
          setTimeout(this.replace);
        },
      },
    },
  );

  /**
   * The keys of an open name. Those of the list too: CodeMirror's own do nothing in the list's first 75 ms, and
   * the key would go to the code, though the reader sees what is chosen.
   */
  const keydown = (event: KeyboardEvent, view: EditorView): boolean => {
    const { key, isComposing, shiftKey, ctrlKey, altKey, metaKey } = event;
    const { state } = view;
    const { open } = state.field(typing);
    if (!open || isComposing || shiftKey || ctrlKey || altKey || metaKey) return false;
    if (key === "Escape") view.dispatch({ effects: leave.of(null) });
    const { length } = currentCompletions(state);
    const at = selectedCompletionIndex(state);
    const way = WAYS[key];
    // A page from what is chosen is CodeMirror's to measure.
    if (way && length > 0 && (at === null || key.startsWith("Arrow"))) {
      const next = ((at ?? (way > 0 ? -1 : length)) + way + length) % length;
      view.dispatch({ effects: setSelectedCompletion(next), annotations: moves.of(true) });
      return true;
    }
    if (key !== "Tab" && key !== "Enter") return false;
    const name = nameAt(state.doc, open.from, open.to) ?? "";
    const chosen = selectedCompletion(state);
    // The leader alone may be the language's own (`/\`): nothing is chosen until the reader moves in the list.
    if (name === "" && !chosen) {
      closeCompletion(view);
      return false;
    }
    const entry = chosen ? entryOf(chosen) : first(name);
    // Another source's.
    if (chosen && !entry) return acceptCompletion(view);
    const takes = chosen !== null || key === "Tab";
    if (entry && (takes || entry.name === name))
      view.dispatch(put(state, { ...open, end: open.to, entry }));
    return takes;
  };

  const shared: Extension = [
    typing,
    replaces,
    LOOK,
    namesSymbol.of((state) => state.field(typing).open !== undefined),
    Prec.highest([
      EditorView.domEventHandlers({ keydown }),
      // A bracket that a name goes on with is not closed.
      EditorView.inputHandler.of((view, from, to, text, insert) => {
        const { open } = view.state.field(typing);
        if (!open || from !== open.to || to !== from) return false;
        const typed = view.state.sliceDoc(open.from + leader.length, from) + text;
        if (first(typed) === undefined) return false;
        view.dispatch(insert());
        return true;
      }),
    ]),
  ];
  const source: CompletionSource = ({ state, pos, explicit }) => list(state, pos, explicit);
  const lists: Extension = [
    autocompletion(),
    unchosen,
    EditorState.languageData.of(() => [{ autocomplete: source }]),
  ];
  const hover = hoverTooltip((view, pos, side) => {
    const found = symbolAt(view.state, side < 0 ? pos - 1 : pos);
    if (!found) return null;
    return {
      pos: found.from,
      end: found.to,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-lsp-documentation";
        dom.append(document.createElement("code"));
        (dom.firstChild as Element).textContent = found.text;
        return { dom };
      },
    };
  });
  const hovers: Extension = [
    hover,
    hoverWords.of((state) => symbolAt(state, state.selection.main.head)?.text),
  ];
  return ({ disabled }) => [
    shared,
    disabled.has("completion") ? [] : lists,
    disabled.has("hover") ? [] : hovers,
  ];
}
