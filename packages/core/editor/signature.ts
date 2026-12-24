/**
 * The session's signature help in the editor (docs/plan.md D85): a tooltip
 * over the call being typed, opened by the server's trigger characters (a completion's too, D207) and
 * by Control or Command+Shift+Space, kept current while the cursor moves, closed by Escape. Of several
 * signatures it shows one and says which of how many; Control or Command+Shift+Down and Up go to the
 * others, and the one gone to stays while its call is typed (D187).
 *
 * While the server still thinks about one place, the next is asked about once the reader pauses, and the
 * question before is cancelled at once (D229): a slow server answers the one that counts, not each key.
 */
import { Prec, StateEffect, StateField, type Transaction } from "@codemirror/state";
import {
  EditorView,
  keymap,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import type { SignatureAnswer } from "../queries/shape.ts";
import { positionAt } from "./code.ts";
import { linkOf, type SessionLink } from "./link.ts";

interface Shown {
  pos: number;
  answer: SignatureAnswer;
  /** Which of the answer's signatures is shown. */
  index: number;
  /** The label of the one the reader went to. */
  chosen?: string | undefined;
  /** The shown signature's documentation as nodes made safe (D111); copied into each tooltip. */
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
          const { signatures } = shown.answer;
          const signature = signatures[shown.index];
          if (!signature) return { dom };
          const line = document.createElement("div");
          line.className = "cm-lsp-signature";
          if (signatures.length > 1) {
            const count = document.createElement("span");
            count.className = "cm-lsp-signature-count";
            count.textContent = `${shown.index + 1}/${signatures.length}`;
            line.append(count);
          }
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
          } else line.append(label);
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

/** `shown` with the documentation of its signature. */
async function documented(link: SessionLink, shown: Shown): Promise<Shown> {
  const said = shown.answer.signatures[shown.index]?.documentation;
  if (!said) return shown;
  return { ...shown, documentation: await link.documentation([said]) };
}

/** Which signature of `answer` to show: the one the reader went to, while the server names it, else the server's. */
export function signatureShown(answer: SignatureAnswer, chosen: string | undefined): number {
  const index = answer.signatures.findIndex((s) => s.label === chosen);
  return index < 0 ? answer.activeSignature : index;
}

/** Shows the signature `by` places on, round the end; not taken where there is one alone. */
const goBy = (by: 1 | -1) => (view: EditorView) => {
  const shown = view.state.field(shownField);
  const link = linkOf(view);
  const count = shown?.answer.signatures.length ?? 0;
  if (!shown || !link || count < 2) return false;
  const index = (shown.index + by + count) % count;
  const chosen = shown.answer.signatures[index]?.label;
  const next: Shown = { ...shown, index, chosen, documentation: null };
  view.dispatch({
    effects: [show.of(next), EditorView.announce.of(`${index + 1}/${count} ${chosen}`)],
  });
  void documented(link, next).then((whole) => {
    if (whole !== next && view.state.field(shownField, false) === next)
      view.dispatch({ effects: show.of(whole) });
  });
  return true;
};

/** How long the reader pauses before the next question, while one waits for its answer (ms). */
const PAUSE_MS = 150;

interface Trigger {
  triggerCharacter?: string;
  retrigger?: boolean;
}

/** The question each editor waits for, asked or to be asked at the pause: the answer to one before is not shown. */
const asked = new WeakMap<EditorView, AbortController>();

/** The question of `view` from now on; the one before is cancelled. */
function question(view: EditorView): AbortController {
  asked.get(view)?.abort();
  const next = new AbortController();
  asked.set(view, next);
  return next;
}

/** Asks for the signature: now, or, while the server still thinks about the one before, at the reader's pause. */
export function askNext(view: EditorView, options: Trigger): void {
  if (!asked.has(view)) return void ask(view, options);
  const waiting = question(view);
  const timer = setTimeout(() => void ask(view, options), PAUSE_MS);
  waiting.signal.addEventListener("abort", () => clearTimeout(timer));
}

/** Asks for the signature at the cursor and shows it (or closes the tooltip). */
async function ask(view: EditorView, options: Trigger = {}): Promise<boolean> {
  const link = linkOf(view);
  const mine = question(view);
  if (!link?.session.capabilities.signatureHelp) {
    asked.delete(view);
    return false;
  }
  const pos = view.state.selection.main.head;
  link.sync();
  const answer = await link.session
    .signatureHelp(positionAt(view.state.doc, pos), { ...options, signal: mine.signal })
    .catch(() => null);
  if (mine.signal.aborted) return false;
  const current = view.state.selection.main.head;
  if (!answer) {
    asked.delete(view);
    if (view.state.field(shownField)) view.dispatch({ effects: show.of(null) });
    return false;
  }
  const chosen = view.state.field(shownField)?.chosen;
  const index = signatureShown(answer, chosen);
  const shown = await documented(link, {
    pos: current,
    answer,
    index,
    chosen,
    documentation: null,
  });
  if (mine.signal.aborted) return false;
  asked.delete(view);
  view.dispatch({
    effects: show.of({ ...shown, pos: Math.min(current, view.state.doc.length) }),
  });
  return true;
}

/**
 * The one of the `triggers` that `tr` typed: what it inserted up to the cursor, as the bracket that
 * closes a typed one stands after it. Of a completion it is the end of that, before a selected place.
 */
export function typedTrigger(tr: Transaction, triggers: readonly string[]): string | undefined {
  const before = tr.newSelection.main.from;
  const completed = tr.isUserEvent("input.complete");
  let typed: string | undefined;
  tr.changes.iterChanges((_fromA, _toA, from, _to, inserted) => {
    const text = inserted.sliceString(0, Math.max(0, before - from));
    typed = triggers.find((t) => t !== "" && (completed ? text.endsWith(t) : text === t)) ?? typed;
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
      const open = u.state.field(shownField) !== null;
      const input = u.docChanged && u.transactions.some((t) => t.isUserEvent("input"));
      // One that is asked for and not here yet counts as open: its answer would be to another place.
      const wanted = open || asked.has(u.view);
      if (!link || !(input || (wanted && u.selectionSet))) return;
      const triggers = link.session.triggerCharacters("signatureHelp");
      const typed = u.transactions.map((tr) => typedTrigger(tr, triggers)).find(Boolean);
      if (typed !== undefined || wanted)
        // After the update: a view cannot be dispatched to inside one.
        queueMicrotask(() =>
          askNext(this.view, {
            ...(typed !== undefined ? { triggerCharacter: typed } : {}),
            retrigger: open,
          }),
        );
    }
    destroy() {
      asked.get(this.view)?.abort();
      asked.delete(this.view);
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
  // Before the editor's own keys: Escape only closes the tooltip and does not leave the editor.
  Prec.highest(
    keymap.of([
      { key: "Mod-Shift-ArrowDown", run: goBy(1) },
      { key: "Mod-Shift-ArrowUp", run: goBy(-1) },
      {
        key: "Escape",
        run: (view) => {
          if (!view.state.field(shownField)) return false;
          asked.get(view)?.abort();
          asked.delete(view);
          view.dispatch({ effects: show.of(null) });
          return true;
        },
      },
    ]),
  ),
];
