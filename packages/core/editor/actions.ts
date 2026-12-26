/**
 * The session's keyed actions in the editor (docs/plan.md D85, D94): go to the definition (F12, and a
 * click with Ctrl or ⌘ held, `definition.ts`),
 * format the document or the selection (Shift+Alt+F), rename (F2), the references (Shift+F12)
 * and the code actions (Ctrl+.). Format and definition act at once; the others ask the reader
 * something first, in a panel the lazy `refactor.ts` draws. Edits apply as the reader's own change, an
 * undo step of its own, but not as typed (they never lift provenance, D115), and only to the reader's
 * code: a format leaves out the spaces and line breaks it changes around it; a format that changes more
 * there, and a rename or a fix that changes anything there, is refused whole, and the reader is told
 * (D213).
 */
import { isolateHistory } from "@codemirror/commands";
import { type EditorView, keymap } from "@codemirror/view";
import type { EditorAid } from "../../data/attributes.ts";
import { codeChanges } from "../queries/edits.ts";
import type { TextEdit } from "../queries/shape.ts";
import { definitionPointer, goToDefinition } from "./definition.ts";
import { positionAt, readersCode } from "./code.ts";
import { linkOf } from "./link.ts";
import { type Command, focusAt, sayRefused } from "./panel.ts";

/**
 * Applies `edits`, the server's answer to what was asked at `version`, as the reader's change. An answer
 * for a text that changed since is dropped; one refused is said.
 */
export function applyEdits(
  view: EditorView,
  version: number,
  edits: readonly TextEdit[],
  event: "input.format" | "input.rename" | "input.fix",
): void {
  const link = linkOf(view);
  if (view.state.readOnly || !link?.isCurrent(version)) return;
  const code = readersCode(view.state);
  const around = event === "input.format" ? "respaced" : "kept";
  const changes = codeChanges(link.session.text, code, edits, around);
  if (!changes) sayRefused(view);
  else if (changes.length > 0)
    view.dispatch({
      changes: changes.map(({ from, to, insert }) => ({
        from: from + code.from,
        to: to + code.from,
        insert,
      })),
      annotations: isolateHistory.of("full"),
      userEvent: event,
    });
}

async function format(view: EditorView): Promise<void> {
  const link = linkOf(view);
  if (!link) return;
  link.sync();
  // A selection formats alone when the server can format a range.
  const { from, to, empty } = view.state.selection.main;
  const range =
    !empty && link.session.capabilities.rangeFormat
      ? { start: positionAt(view.state.doc, from), end: positionAt(view.state.doc, to) }
      : undefined;
  const answer = await link.session.format(range).catch(() => null);
  if (answer) applyEdits(view, answer.version, answer.edits, "input.format");
}

/** The panels that ask the reader before a request (D94): their chunk loads on first use. */
const REFACTOR = { load: () => import("./refactor.ts").then((m) => m.run) };

/** Opens a panel of the lazy `refactor.ts`. */
async function ask(view: EditorView, command: Command): Promise<boolean> {
  const from = focusAt();
  return (await REFACTOR.load())(view, command, from);
}

export { ask as runCommand, sayRefused };

/** The keys, but those `disable` names: `format`, `rename`, `references`, `code-actions` (D94). */
export function actionsExtension(disable: ReadonlySet<EditorAid>) {
  const key = (name: EditorAid, spec: string, run: (view: EditorView) => Promise<unknown>) =>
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
