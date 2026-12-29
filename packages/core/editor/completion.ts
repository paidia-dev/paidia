/**
 * The session's completion in the editor (docs/plan.md D85, D187): a completion source that asks the
 * model's `LspSession`.
 *
 * An item may change the document elsewhere too, such as an import at its start. Those edits are made
 * with the name, in one step, or right after it if the server gives them only when asked
 * (`completionItem/resolve`); the item chosen in the list is asked for ahead. They touch the reader's
 * code alone: if one reaches hidden code, text that changed since or the name itself, none is made,
 * and the name goes in without them. Where the reader goes on in the name's text is `places.ts` (D207).
 */
import {
  autocompletion,
  closeCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
  pickedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { EditorState, type Extension, Prec, type TransactionSpec } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import type { Position, Range } from "../../protocol/index.ts";
import { checkChanges, type TextChange } from "../changes.ts";
import { justTyped } from "../editor.ts";
import type { CompletionItem } from "../queries/shape.ts";
import type { Place } from "../queries/snippet.ts";
import { brings } from "./brought.ts";
import { positionAt, readersCode } from "./code.ts";
import { linkOf, type SessionLink } from "./link.ts";
import { begun, choicesHere, offerChoices } from "./places.ts";
import { namesSymbol, wordBefore } from "./typing.ts";

/** CodeMirror's completion type for LSP's `CompletionItemKind`. */
const TYPES: Record<number, string> = {
  1: "text",
  2: "method",
  3: "function",
  4: "class",
  5: "property",
  6: "variable",
  7: "class",
  8: "interface",
  9: "namespace",
  10: "property",
  12: "constant",
  13: "enum",
  14: "keyword",
  17: "text",
  20: "enum",
  21: "constant",
  22: "type",
  23: "property",
  24: "keyword",
  25: "type",
};

/** `changes` in the document's order; undefined if one is not in the reader's code, or two overlap. */
function possible(state: EditorState, changes: readonly TextChange[]): TextChange[] | undefined {
  const { from, to } = readersCode(state);
  // Stable: what goes in where the name starts comes before it.
  const all = [...changes].sort((a, b) => a.from - b.from || a.to - b.to);
  try {
    checkChanges(all, state.doc.length);
  } catch {
    return undefined;
  }
  return all.some((c) => c.from < from || c.to > to) ? undefined : all;
}

/**
 * Puts the name in, with what its item changes `besides` if that is possible. The cursor goes after the
 * name, or to the first of its `places`.
 */
export function accepted(
  state: EditorState,
  name: TextChange,
  besides: readonly TextChange[],
  places: readonly Place[] = [],
): TransactionSpec {
  const all = possible(state, [...besides, name]) ?? [name];
  const inserted = state.toText(name.insert).toString();
  const length = (c: TextChange) => state.toText(c.insert).length;
  const moved = all
    .slice(0, all.indexOf(name))
    .reduce((sum, c) => sum + length(c) - (c.to - c.from), 0);
  const start = name.from + moved;
  const changes = state.changes(all);
  const goesOn = places.length > 0 && possible(state, [name]);
  const next = goesOn ? begun(state, changes, start, places) : undefined;
  return {
    changes,
    // Where hidden code is in the way nothing goes in, so there are no places either.
    ...(next ?? { selection: { anchor: start + length(name) } }),
    ...(next ? { effects: [...next.effects, ...brings(state, start, inserted)] } : {}),
    scrollIntoView: true,
    userEvent: "input.complete",
  };
}

/** `item`, for the list asked for after `word` in the text of `version`. */
function toCompletion(
  item: CompletionItem,
  link: SessionLink,
  word: Range,
  version: number,
): Completion {
  const { session } = link;
  const { detail, range, insertText: insert, stops: places } = item;
  const { sortText, filterText = item.label } = item;
  /** The item with what the server gives only when asked for it, once it is here. */
  let got = session.resolvesCompletion ? undefined : item;
  let asked: Promise<CompletionItem> | undefined;
  const whole = () => (asked ??= session.resolveCompletion(item).then((it) => (got = it)));

  /** What the item changes elsewhere, placed in the document as it is now. */
  const besides = (): TextChange[] => {
    const changes = link.placeEdits(version, (got ?? item).additionalTextEdits ?? []) ?? [];
    // LSP does not say which text an edit given later counts from. Before the name it is the same text.
    const start = link.place(version, word.start, -1) ?? 0;
    return got !== item && changes.some((c) => c.to > start) ? [] : changes;
  };

  const apply = (view: EditorView, completion: Completion, from: number, to: number): void => {
    // The server's own range, with what was typed in it since; else the word before the cursor.
    const first = (range && link.place(version, range.start, -1)) ?? from;
    const last = (range && link.place(version, range.end, 1)) ?? to;
    const name = { from: first, to: Math.max(first, last), insert };
    const waits = !got && !item.additionalTextEdits;
    view.dispatch({
      ...accepted(view.state, name, besides(), places),
      annotations: pickedCompletion.of(completion),
    });
    offerChoices(view);
    if (waits)
      void whole().then(() => {
        if (linkOf(view) !== link || view.state.readOnly) return;
        const changes = possible(view.state, besides());
        if (changes?.length) view.dispatch({ changes, userEvent: "input.complete" });
      });
  };
  const same = (a: Position, b: Position) => a.line === b.line && a.character === b.character;
  const ofWord = !range || (same(range.start, word.start) && same(range.end, word.end));

  return {
    label: filterText,
    ...(filterText === item.label ? {} : { displayLabel: item.label }),
    ...(sortText ? { sortText } : {}),
    ...(detail ? { detail } : {}),
    ...(item.kind !== undefined && TYPES[item.kind] ? { type: TYPES[item.kind] as string } : {}),
    // As a text CodeMirror drops an item it has twice.
    apply: got && ofWord && !item.additionalTextEdits && !places ? insert : apply,
    ...(item.documentation || !got
      ? {
          info: async () => {
            const { documentation } = await whole();
            if (!documentation) return null;
            const nodes = await link.documentation([documentation]);
            const dom = document.createElement("div");
            dom.className = "cm-lsp-documentation";
            if (nodes) dom.append(nodes);
            return dom;
          },
        }
      : {}),
  };
}

/** The completion source for an editor that is a client of a session (the link must be installed). */
export function sessionCompletion(): CompletionSource {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    if (context.state.facet(namesSymbol).some((names) => names(context.state))) return null;
    const here = context.explicit ? choicesHere(context.state) : undefined;
    // While the reader has not typed there: then it is the server's to complete.
    if (here?.choices.includes(context.state.sliceDoc(here.from, here.to)))
      return {
        from: here.from,
        to: here.to,
        options: here.choices.map((label) => ({ label })),
        filter: false,
      };
    const view = context.view;
    const link = view && linkOf(view);
    if (!view || !link?.session.capabilities.completion) return null;
    const session = link.session;
    const from = wordBefore(context.state, context.pos);
    const before = context.state.sliceDoc(Math.max(0, context.pos - 1), context.pos);
    const triggered = before !== "" && session.triggerCharacters("completion").includes(before);
    if (!context.explicit && !triggered && from === context.pos) return null;
    const version = link.sync();
    // CodeMirror gives a question up: another took its place, the list was closed.
    const asked = new AbortController();
    context.addEventListener("abort", () => asked.abort());
    const answer = await session.completion(positionAt(context.state.doc, context.pos), {
      signal: asked.signal,
      ...(triggered && !context.explicit ? { triggerCharacter: before } : {}),
      explicit: context.explicit,
    });
    if (context.aborted) return null;
    if (answer.items.length === 0)
      // If the reader typed on meanwhile, CodeMirror asks again after an outdated list, not after null.
      return view.state.doc === context.state.doc ? null : { from, options: [] };
    const { doc } = context.state;
    const range = { start: positionAt(doc, from), end: positionAt(doc, context.pos) };
    return {
      from,
      options: answer.items.map((i) => toCompletion(i, link, range, version)),
      // A partial list is asked again as the word grows.
      ...(answer.incomplete
        ? {}
        : { validFor: (_, from, to, state) => from === to || wordBefore(state, to) === from }),
    };
  };
}

/**
 * The server came while the cursor stands behind a word or a trigger that the reader typed last (D178):
 * asks now, as nobody was there to ask then. In a turn of its own, as an update of the editor brings the
 * session.
 */
const late = ViewPlugin.define((view) => {
  const timer = setTimeout(() => {
    const { state, hasFocus } = view;
    if (!hasFocus || !view.plugin(justTyped)?.typed) return;
    const at = state.selection.main.head;
    const triggers = linkOf(view)?.session.triggerCharacters("completion") ?? [];
    if (wordBefore(state, at) < at || triggers.includes(state.sliceDoc(at - 1, at)))
      startCompletion(view);
  });
  return { destroy: () => clearTimeout(timer) };
});

/**
 * CodeMirror's Escape closes a list that has nothing to show, or is not here yet, too: the reader saw nothing
 * happen, and their next Tab indented. Closed here, before the keys, it leaves Escape to the editor (D61).
 */
const unseen = Prec.highest(
  EditorView.domEventHandlers({
    keydown: (event, view) => {
      if (event.key === "Escape" && !view.dom.querySelector(".cm-tooltip-autocomplete"))
        closeCompletion(view);
      return false;
    },
  }),
);

const source = sessionCompletion();

/**
 * The extension: CodeMirror's completion with its keys, which the editor has with a server alone
 * (D213), and the source as language data. One function for all: CodeMirror tells a source's
 * results apart by its identity.
 */
export const completionExtension: Extension = [
  autocompletion(),
  EditorState.languageData.of(() => [{ autocomplete: source }]),
  late,
  unseen,
];
