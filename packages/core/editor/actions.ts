/**
 * The session's keyed actions in the editor (docs/plan.md D85, D94): jump to definition (F12),
 * format the document or the selection (Shift+Alt+F), rename (F2), the references (Shift+F12)
 * and the code actions (Ctrl+.). Format and definition act at once; the others ask the reader
 * something first, in a panel the lazy `refactor.ts` draws. Edits apply as the reader's own
 * typing but not as typed (they never lift provenance, D115), and only to the reader's code:
 * one that reaches into hidden code (setup, prelude) refuses the whole.
 */
import { EditorSelection } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { EditorFeature } from "../../data/attributes.ts";
import { codeChanges } from "../queries/edits.ts";
import type { TextEdit } from "../queries/shape.ts";
import { linkOf, positionOf, sessionSetup } from "./link.ts";
import type { Command } from "./panel.ts";

/** Applies `edits` (against the document the server heard) as the reader's change; whether it did. */
export function applyEdits(
  view: EditorView,
  edits: readonly TextEdit[],
  event = "input.format",
): boolean {
  const setup = view.state.facet(sessionSetup);
  if (!setup || view.state.readOnly) return false;
  const changes = codeChanges(view.state.doc.toString(), setup.codeStart, edits);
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

async function definition(view: EditorView): Promise<void> {
  const link = linkOf(view);
  if (!link?.session.capabilities.definition) return;
  const version = link.sync();
  const found = await link.session
    .definition(positionOf(view.state.doc, view.state.selection.main.head))
    .catch(() => []);
  const here = found.find((l) => l.uri === link.session.uri);
  if (!here && found[0]) return toFile(view, found[0].uri, link.session.uri);
  const at = here ? link.place(version, here.range.start, 1) : null;
  if (at === null || at > view.state.doc.length) return;
  view.dispatch({ selection: EditorSelection.cursor(at), scrollIntoView: true });
  view.focus();
}

/**
 * A definition in a file beside the code, named in place of the document's last segment (D179):
 * opens the file's box above the code and goes to it. Nothing where no box shows such a file.
 */
function toFile(view: EditorView, uri: string, own: string): void {
  const directory = own.slice(0, own.lastIndexOf("/") + 1);
  if (!uri.startsWith(directory)) return;
  let name: string;
  try {
    name = decodeURIComponent(uri.slice(directory.length));
  } catch {
    return; // The server's own words.
  }
  // The editor draws what is in view alone: its decorations say which files have a box.
  const start = view.state.facet(sessionSetup)?.codeStart ?? 0;
  let shown = false;
  for (const set of view.state.facet(EditorView.decorations))
    if (typeof set !== "function")
      set.between(start, start, (_from, _to, { spec }) => {
        shown ||= spec.file === name;
      });
  if (!shown) return;
  view.dispatch({ effects: EditorView.scrollIntoView(start) });
  // Reading the layout makes that scroll now, not after the one below.
  view.coordsAtPos(start);
  for (const summary of view.dom.querySelectorAll<HTMLElement>(".pg-note-file > summary")) {
    if (summary.textContent !== name) continue;
    (summary.parentElement as HTMLDetailsElement).open = true;
    summary.scrollIntoView({ block: "nearest" });
    summary.focus({ preventScroll: true });
  }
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
  if (link.session.text !== view.state.doc.toString()) return;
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
  return keymap.of([
    ...key("definition", "F12", definition),
    ...key("format", "Shift-Alt-f", format),
    ...key("rename", "F2", (view) => ask(view, "rename")),
    ...key("references", "Shift-F12", (view) => ask(view, "references")),
    ...key("code-actions", "Mod-.", (view) => ask(view, "code-actions")),
  ]);
}
