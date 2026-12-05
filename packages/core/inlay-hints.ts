/**
 * What the editor draws of a server's inlay hints (docs/plan.md D61): each hint as quiet
 * text at its place, such as a value's type after its definition. `editor/tokens.ts` asks
 * the session (only a server that offers them, `inlayHintProvider`) and places the answer.
 */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";

/** An inlay hint as LSP gives it, in the fields read here. */
export interface InlayHint {
  position: { line: number; character: number };
  label: string | { value: string }[];
  /** 1: a type, 2: a parameter. */
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

/** A hint's text: its label, or its label's parts joined, with its padding. */
export function hintText(hint: InlayHint): string {
  const label =
    typeof hint.label === "string" ? hint.label : hint.label.map((p) => p.value).join("");
  return `${hint.paddingLeft ? " " : ""}${label}${hint.paddingRight ? " " : ""}`;
}

export class Hint extends WidgetType {
  readonly text: string;
  constructor(text: string) {
    super();
    this.text = text;
  }
  override eq(other: Hint): boolean {
    return other.text === this.text;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "pg-inlay-hint";
    span.textContent = this.text;
    // The same information is in hover, and Ctrl/Cmd+I reads it: not read twice.
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

export const setHints = StateEffect.define<DecorationSet>();

export const hintsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setHints)) return e.value;
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});
