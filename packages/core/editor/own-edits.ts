/**
 * Whose a change of CodeMirror's document is (docs/plan.md D192): the reader's where it shows, and
 * from elsewhere otherwise, as the text of a collaborator that a site's extension writes there.
 */
import { type Extension, Transaction } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";

/**
 * How a change shows that it is the reader's: it names a user event (`named`), as every edit of
 * CodeMirror's input and nearly every command of its packages does; or it says nothing and is made
 * while a key, a press or an input of the reader's in the editor is handled (`pressed`): a command
 * bound to a key, an extension's button.
 */
export type Whose = "named" | "pressed" | undefined;

export interface OwnEdits {
  /** Hears the reader's events in the editor, its panels and tooltips included. */
  readonly extension: Extension;
  /** Asked while the editor tells its listeners of `tr`. */
  whose(tr: Transaction): Whose;
}

/** What the reader does that a handler answers with an edit. Moving, scrolling and focus are not among them. */
const ACTS = [
  "keydown",
  "beforeinput",
  "input",
  "change",
  "pointerdown",
  "mousedown",
  "click",
  "cut",
  "paste",
  "drop",
] as const;

export function ownEdits(): OwnEdits {
  let act: Event | undefined;
  const hear = (event: Event) => {
    if (event.isTrusted) act = event;
  };
  return {
    extension: ViewPlugin.define(({ dom }) => {
      for (const type of ACTS) dom.addEventListener(type, hear, { capture: true });
      return {
        destroy: () => {
          for (const type of ACTS) dom.removeEventListener(type, hear, { capture: true });
        },
      };
    }),
    whose(tr) {
      if (tr.annotation(Transaction.remote)) return undefined;
      if (tr.annotation(Transaction.userEvent) !== undefined) return "named";
      // An event has a phase only while its listeners are called: a timer or a promise that one of
      // them started, and whatever the network brings, come after.
      return act !== undefined && act.eventPhase !== 0 ? "pressed" : undefined;
    },
  };
}
