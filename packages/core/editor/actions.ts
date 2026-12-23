/**
 * The session's keyed actions in the editor (docs/plan.md D85, D94): go to the definition (F12, and a
 * click with Ctrl or ⌘ held, `definition.ts`),
 * format the document or the selection (Shift+Alt+F), rename (F2), the references (Shift+F12)
 * and the code actions (Ctrl+.). Format and definition act at once; the others ask the reader
 * something first, in a panel the lazy `refactor.ts` draws. Edits apply as the reader's own
 * typing but not as typed (they never lift provenance, D115), and only to the reader's code:
 * one that reaches into hidden code (setup, prelude) refuses the whole.
 */
import { type EditorView, keymap } from "@codemirror/view";
import type { EditorFeature } from "../../data/attributes.ts";
import { codeChanges } from "../queries/edits.ts";
import type { TextEdit } from "../queries/shape.ts";
import { definitionPointer, goToDefinition } from "./definition.ts";
import { codeEndOf } from "./fixed.ts";
import { linkOf, positionOf, sessionSetup, sessionText } from "./link.ts";
import type { Command } from "./panel.ts";

/** Applies `edits` (against the document the server heard) as the reader's change; whether it did. */
export function applyEdits(
  view: EditorView,
  edits: readonly TextEdit[],
  event = "input.format",
): boolean {
  const setup = view.state.facet(sessionSetup);
  if (!setup || view.state.readOnly) return false;
  const changes = codeChanges(
    sessionText(view.state),
    setup.codeStart,
    edits,
    codeEndOf(view.state),
  );
  if (!changes) return false;
  if (changes.length === 0) return true;
  view.dispatch({
    changes: changes.map((c) => ({
      from: c.from + setup.codeStart,
      to: c.to + setup.codeStart,
      insert: c.insert,
    })),
    userEvent: event,
  });
  return true;
}

async function format(view: EditorView): Promise<void> {
  const link = linkOf(view);
  if (!link) return;
  link.sync();
  // A selection formats alone when the server can format a range.
  const { from, to, empty } = view.state.selection.main;
  const range =
    !empty && link.session.capabilities.rangeFormat
      ? { start: positionOf(view.state.doc, from), end: positionOf(view.state.doc, to) }
      : undefined;
  const answer = await link.session.format(range).catch(() => null);
  // Typing since the request makes its edits stale.
  if (!answer || !link.session.isCurrent(answer.version)) return;
  if (link.session.text !== sessionText(view.state)) return;
  applyEdits(view, answer.edits);
}

/** The panels that ask the reader before a request (D94): their chunk loads on first use. */
const REFACTOR = { load: () => import("./refactor.ts").then((m) => m.run) };

/** Opens a panel of the lazy `refactor.ts`. */
async function ask(view: EditorView, command: Command): Promise<boolean> {
  return (await REFACTOR.load())(view, command);
}

export { ask as runCommand };

/** The keys, but those `disable` names: `format`, `rename`, `references`, `code-actions` (D94). */
export function actionsExtension(disable: ReadonlySet<EditorFeature>) {
  const key = (name: EditorFeature, spec: string, run: (view: EditorView) => Promise<unknown>) =>
    disable.has(name)
      ? []
      : [
          {
            key: spec,
            run: (view: EditorView) => {
              void run(view).catch(() => {});
              return true;
            },
            preventDefault: true,
          },
        ];
  const keys = keymap.of([
    ...key("definition", "F12", goToDefinition),
    ...key("format", "Shift-Alt-f", format),
    ...key("rename", "F2", (view) => ask(view, "rename")),
    ...key("references", "Shift-F12", (view) => ask(view, "references")),
    ...key("code-actions", "Mod-.", (view) => ask(view, "code-actions")),
  ]);
  return disable.has("definition") ? keys : [keys, definitionPointer];
}
