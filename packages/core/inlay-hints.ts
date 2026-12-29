/**
 * What the editor draws of a server's inlay hints (docs/plan.md D61, D253): each hint as quiet
 * text at its place, such as a value's type after its definition. `editor/tokens.ts` asks
 * the session (only a server that offers them, `inlayHintProvider`) and places the answer.
 * What the server says of a hint or of a part of its label is shown by `editor/hover.ts`, and a
 * part's place is gone to by `editor/definition.ts`.
 */
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import type { InlayHintAnswer, InlayHintPart, Markup } from "./queries/shape.ts";

/** The hint that each element of an editor draws. */
const drawn = new WeakMap<Element, InlayHintAnswer>();

const partsOf = ({ label, parts }: InlayHintAnswer): readonly InlayHintPart[] =>
  parts ?? [{ value: label }];

export class Hint extends WidgetType {
  readonly hint: InlayHintAnswer;
  /** All that it draws and says, to compare. */
  readonly #key: string;
  constructor(hint: InlayHintAnswer) {
    super();
    this.hint = hint;
    this.#key = JSON.stringify({ ...hint, position: undefined });
  }
  override eq(other: Hint): boolean {
    return other.#key === this.#key;
  }
  toDOM(): HTMLElement {
    const root = document.createElement("span");
    root.className = "pg-inlay-hint";
    const { paddingLeft, paddingRight } = this.hint;
    const parts = partsOf(this.hint).map(({ value }) => {
      const part = document.createElement("span");
      part.textContent = value;
      return part;
    });
    root.append(paddingLeft ? " " : "", ...parts, paddingRight ? " " : "");
    // Hover has the same information, and Ctrl/Cmd+I reads it: not read twice.
    root.setAttribute("aria-hidden", "true");
    drawn.set(root, this.hint);
    return root;
  }
  /** The pointer over a hint is over the code: it is at the hint's place, and a click puts the cursor there. */
  override ignoreEvent(): boolean {
    return false;
  }
}

/** The hint under the pointer, and the part of its label there with its element. */
export interface PointedHint {
  readonly hint: InlayHintAnswer;
  readonly part?: InlayHintPart | undefined;
  readonly element?: Element | undefined;
}

export function pointedHint(view: EditorView): PointedHint | undefined {
  const root = view.contentDOM.querySelector(".pg-inlay-hint:hover");
  const hint = root && drawn.get(root);
  if (!hint) return undefined;
  const at = [...root.children].findIndex((part) => part.matches(":hover"));
  return { hint, part: partsOf(hint)[at], element: root.children[at] };
}

/** What the server says of a hint: of the part `of` its label, or of each part, and of the whole. */
export const hintWords = (hint: InlayHintAnswer, of = partsOf(hint)): Markup[] =>
  [...of, hint].flatMap(({ tooltip }) => (tooltip ? [tooltip] : []));

export const setHints = StateEffect.define<DecorationSet>();

export const hintsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setHints)) return e.value;
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** The hints at the offset `pos`. */
export function hintsAt(state: EditorState, pos: number): InlayHintAnswer[] {
  const found: InlayHintAnswer[] = [];
  state.field(hintsField, false)?.between(pos, pos, (_from, _to, { spec }) => {
    found.push((spec.widget as Hint).hint);
  });
  return found;
}
