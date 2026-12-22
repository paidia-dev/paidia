/**
 * The session's completion in the editor (docs/plan.md D85): a completion
 * source that asks the model's `LspSession`.
 */
import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
  startCompletion,
} from "@codemirror/autocomplete";
import { EditorState, type Extension } from "@codemirror/state";
import { type EditorView, ViewPlugin } from "@codemirror/view";
import { justTyped } from "../editor.ts";
import { render } from "../queries/markup.ts";
import type { CompletionItem } from "../queries/shape.ts";
import { linkOf, positionOf } from "./link.ts";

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

const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|\-/]/g, "\\$&");

function toCompletion(
  item: CompletionItem,
  view: EditorView,
  at: { from: number; to: number },
  version: number,
): Completion {
  const link = linkOf(view);
  const range =
    item.range && link
      ? {
          from: link.place(version, item.range.start, 1),
          to: link.place(version, item.range.end, -1),
        }
      : undefined;
  const replaces =
    range && range.from !== null && range.to !== null && range.to >= range.from
      ? { from: range.from, to: range.to }
      : undefined;
  const documentation = item.documentation;
  return {
    label: item.label,
    ...(item.detail ? { detail: item.detail } : {}),
    ...(item.kind !== undefined && TYPES[item.kind] ? { type: TYPES[item.kind] as string } : {}),
    // A server's own range replaces what it says; else the word before the cursor.
    apply:
      replaces && (replaces.from !== at.from || replaces.to !== at.to)
        ? (v: EditorView) => {
            v.dispatch({
              changes: { ...replaces, insert: item.insertText },
              selection: { anchor: replaces.from + item.insertText.length },
              userEvent: "input.complete",
            });
          }
        : item.insertText,
    ...(documentation
      ? {
          info: async () => {
            const { nodes } = await render([documentation], link?.session.foreignMarkup() ?? false);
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
    const view = context.view;
    const link = view && linkOf(view);
    if (!view || !link?.session.capabilities.completion) return null;
    const session = link.session;
    const wordChars = context.state.languageDataAt<string>("wordChars", context.pos).join("") || "";
    const word = context.matchBefore(new RegExp(`[\\w${escapeRegExp(wordChars)}]*`));
    const before = context.state.sliceDoc(Math.max(0, context.pos - 1), context.pos);
    const triggered = before !== "" && session.triggerCharacters("completion").includes(before);
    if (!context.explicit && !triggered && (!word || word.from === word.to)) return null;
    const version = link.sync();
    const answer = await session.completion(positionOf(context.state.doc, context.pos), {
      ...(triggered && !context.explicit ? { triggerCharacter: before } : {}),
      explicit: context.explicit,
    });
    if (context.aborted || answer.items.length === 0) return null;
    const from = word && word.from !== word.to ? word.from : context.pos;
    const at = { from, to: context.pos };
    return {
      from,
      options: answer.items.map((i) => toCompletion(i, view, at, version)),
      // A partial list is asked again as the word grows.
      ...(answer.incomplete ? {} : { validFor: new RegExp(`^[\\w${escapeRegExp(wordChars)}]*$`) }),
    };
  };
}

/**
 * The server came while the cursor stands behind a trigger that the reader typed (D178): asks now, as
 * nobody was there to ask then. In a turn of its own, as an update of the editor brings the session.
 */
const late = ViewPlugin.define((view) => {
  const timer = setTimeout(() => {
    const { state, hasFocus } = view;
    const at = state.selection.main.head;
    const triggers = linkOf(view)?.session.triggerCharacters("completion") ?? [];
    if (hasFocus && state.field(justTyped, false) && triggers.includes(state.sliceDoc(at - 1, at)))
      startCompletion(view);
  });
  return { destroy: () => clearTimeout(timer) };
});

const source = sessionCompletion();

/**
 * The extension: the source as language data, so the editor's own `autocompletion()` calls it.
 * One function for all: CodeMirror tells a source's results apart by its identity.
 */
export const completionExtension: Extension = [
  EditorState.languageData.of(() => [{ autocomplete: source }]),
  late,
];
