/**
 * The session's signature help in the editor (docs/plan.md D85): a tooltip
 * over the call being typed, opened by the server's trigger characters and by
 * Control or Command+Shift+Space, kept current while the cursor moves, closed
 * by Escape.
 */
import { Prec, StateEffect, StateField, type Transaction } from "@codemirror/state";
import {
  type EditorView,
  keymap,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { render } from "../queries/markup.ts";
import type { SignatureAnswer } from "../queries/shape.ts";
import { linkOf, positionOf } from "./link.ts";

interface Shown {
  pos: number;
  answer: SignatureAnswer;
  /** The active signature's documentation as nodes made safe (D111); copied into each tooltip. */
  documentation: DocumentFragment | null;
}

const show = StateEffect.define<Shown | null>();

const shownField = StateField.define<Shown | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(show)) return e.value;
    if (value && tr.docChanged) return { ...value, pos: tr.changes.mapPos(value.pos) };
    return value;
  },
  provide: (f) =>
    showTooltip.compute([f], (state): Tooltip | null => {
      const shown = state.field(f);
      if (!shown) return null;
      return {
        pos: shown.pos,
        above: true,
        strictSide: true,
        arrow: false,
        create: () => {
          const dom = document.createElement("div");
          dom.className = "cm-lsp-signature-tooltip";
          const signature = shown.answer.signatures[shown.answer.activeSignature];
          if (!signature) return { dom };
          const line = document.createElement("div");
          line.className = "cm-lsp-signature";
          const active =
            signature.parameters[signature.activeParameter ?? shown.answer.activeParameter];
          const label = signature.label;
          let range: [number, number] | undefined;
          if (active) {
            if (Array.isArray(active.label)) range = active.label;
            else {
              const at = label.indexOf(active.label);
              if (at >= 0) range = [at, at + active.label.length];
            }
          }
          if (range) {
            line.append(label.slice(0, range[0]));
            const strong = document.createElement("strong");
            strong.className = "cm-lsp-active-parameter";
            strong.textContent = label.slice(range[0], range[1]);
            line.append(strong, label.slice(range[1]));
          } else line.textContent = label;
          dom.append(line);
          if (shown.documentation?.hasChildNodes()) {
            const docs = document.createElement("div");
            docs.className = "cm-lsp-documentation";
            docs.append(shown.documentation.cloneNode(true));
            dom.append(docs);
          }
          return { dom };
        },
      };
    }),
});

/** Asks for the signature at the cursor and shows it (or closes the tooltip). */
async function ask(
  view: EditorView,
  options: { triggerCharacter?: string; retrigger?: boolean } = {},
): Promise<boolean> {
  const link = linkOf(view);
  if (!link?.session.capabilities.signatureHelp) return false;
  const pos = view.state.selection.main.head;
  link.sync();
  const answer = await link.session
    .signatureHelp(positionOf(view.state.doc, pos), options)
    .catch(() => null);
  const current = view.state.selection.main.head;
  if (!answer) {
    if (view.state.field(shownField)) view.dispatch({ effects: show.of(null) });
    return false;
  }
  const active = answer.signatures[answer.activeSignature];
  const documentation = active?.documentation
    ? (await render([active.documentation], link.session.foreignMarkup())).nodes
    : null;
  view.dispatch({
    effects: show.of({ pos: Math.min(current, view.state.doc.length), answer, documentation }),
  });
  return true;
}

/** The one of the `triggers` that `tr` typed: what it inserted up to the cursor, as the bracket that closes a typed one stands after it. */
export function typedTrigger(tr: Transaction, triggers: readonly string[]): string | undefined {
  const head = tr.newSelection.main.head;
  let typed: string | undefined;
  tr.changes.iterChanges((_fromA, _toA, from, _to, inserted) => {
    const text = inserted.toString().slice(0, Math.max(0, head - from));
    if (triggers.includes(text)) typed = text;
  });
  return typed;
}

const plugin = ViewPlugin.fromClass(
  class {
    readonly view: EditorView;
    constructor(view: EditorView) {
      this.view = view;
    }
    update(u: ViewUpdate) {
      const link = linkOf(u.view);
      if (!link || !u.docChanged || !u.transactions.some((t) => t.isUserEvent("input"))) return;
      const triggers = link.session.triggerCharacters("signatureHelp");
      const open = u.state.field(shownField) !== null;
      const typed = u.transactions.map((tr) => typedTrigger(tr, triggers)).find(Boolean);
      if (typed !== undefined || open)
        // After the update: a view cannot be dispatched to inside one.
        queueMicrotask(
          () =>
            void ask(this.view, {
              ...(typed !== undefined ? { triggerCharacter: typed } : {}),
              retrigger: open,
            }),
        );
    }
  },
);

export const signatureExtension = [
  shownField,
  plugin,
  keymap.of([
    {
      key: "Mod-Shift-Space",
      run: (view) => {
        void ask(view);
        return true;
      },
    },
  ]),
  // Before the editor's own Escape (which leaves the editor): this one only closes the tooltip.
  Prec.highest(
    keymap.of([
      {
        key: "Escape",
        run: (view) => {
          if (!view.state.field(shownField)) return false;
          view.dispatch({ effects: show.of(null) });
          return true;
        },
      },
    ]),
  ),
];
