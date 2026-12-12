/**
 * The editor's one extension point (docs/plan.md D138): configuration added to a running
 * editor in a compartment of its own (`StateEffect.appendConfig`), later replaced or emptied in
 * place. CodeMirror documents this as the way to add and change configuration (its
 * configuration example). A full reconfigure (the effect that replaces the whole configuration)
 * would drop everything appended, so the framework never dispatches one
 * (`biome-plugins/no-full-reconfigure.grit`).
 */
import { Compartment, type Extension, StateEffect, type TransactionSpec } from "@codemirror/state";

/** What `extend()` added: replaced or taken away in place, the rest of the editor as it was. */
export interface ExtensionSlot {
  /** Replaces what this slot holds. */
  set(next: Extension): void;
  /** Empties the slot; a later `set()` fills it again. */
  remove(): void;
}

/** `extend()` for an editor whose transactions go through `dispatch`. */
export const extender =
  (dispatch: (spec: TransactionSpec) => void) =>
  (first: Extension): ExtensionSlot => {
    const slot = new Compartment();
    dispatch({ effects: StateEffect.appendConfig.of(slot.of(first)) });
    return {
      set: (next) => dispatch({ effects: slot.reconfigure(next) }),
      remove: () => dispatch({ effects: slot.reconfigure([]) }),
    };
  };
