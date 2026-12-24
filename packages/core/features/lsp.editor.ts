/**
 * The `lsp` feature's part of the editor (docs/plan.md D85, D114, D130, D138): on the `full` rung,
 * the extensions that make the editor a client of the session (`editor-lsp.ts`), highlights and
 * folding where the server offers them (`editor/capable.ts`), the diagnostics the editor shows,
 * told to the feature, and the toolbar's commands run in the editor. The feature registers one
 * part per session, so the part follows the session; a mounted editor registers its command
 * runner with the feature, which keeps no editor.
 */
import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { type Diagnostic, diagnosticsIn } from "../editor.ts";
import { codeReader } from "../editor/code.ts";
import { giveProblems, SERVER } from "../editor/problems.ts";
import type { LspSession } from "../lsp-session.ts";
import type { EditorContext } from "../model/feature.ts";

/** A command the toolbar runs in the editor: it asks the reader there (D94). */
export type ServerCommand = "rename" | "code-actions";

/** The feature's side, as an editor sees it. */
export interface ServerSide {
  /** The diagnostics the editor shows now, in the document's positions. */
  diagnostics(found: Diagnostic[]): void;
  /** An editor that shows the session mounted; the function returned is called when it goes. */
  mounted(editor: ServerEditor): () => void;
}

/** An editor that shows the session, as the feature uses it. */
export interface ServerEditor {
  /** Runs a command at the cursor; whether it opened a panel. */
  run(name: ServerCommand): Promise<boolean>;
  /** Tells the reader that an answer of the server's was refused (D213). */
  refused(): void;
}

/** The session's extensions, the `full` rung's chunk (D114). */
const SESSION = { load: () => import("../editor-lsp.ts") };
/** Highlights and folding: code only a server that offers them downloads (D130). */
const CAPABLE = { load: () => import("../editor/capable.ts").then((m) => m.capable) };

/** The part for one session: loaded once, then made for each editor's context. */
export async function serverPart(
  session: LspSession,
  side: ServerSide,
): Promise<(context: EditorContext) => Extension> {
  const caps = session.capabilities;
  const [{ sessionExtensions, runCommand, sayRefused }, capable] = await Promise.all([
    SESSION.load(),
    caps.highlight || caps.folding ? CAPABLE.load() : undefined,
  ]);
  const report = EditorView.updateListener.of((update) => {
    const given = update.transactions.flatMap((tr) => tr.effects);
    if (given.some((effect) => effect.is(giveProblems) && effect.value.by === SERVER))
      side.diagnostics(diagnosticsIn(update.state));
  });
  const runner = ViewPlugin.define((view) => ({
    destroy: side.mounted({
      run: (name) => runCommand(view, name),
      refused: () => sayRefused(view),
    }),
  }));
  return (context) =>
    context.rung === "full"
      ? [
          codeReader.of(context.readersCode),
          sessionExtensions(session, context.disabled),
          capable?.(caps, context.disabled) ?? [],
          report,
          runner,
        ]
      : [];
}
