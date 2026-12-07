/**
 * The editor as a client of the language-server session (docs/plan.md D85):
 * one extension that links a view to a session and adds each feature the
 * session serves, unless `disable` names it (highlights and folding, which only some servers
 * serve, are `capable.ts`, loaded by the `lsp` feature). The `full` rung's code (D114): its
 * entry is `../editor-lsp.ts`, loaded only when the playground has a server.
 */
import { codeFolding, foldKeymap, foldService } from "@codemirror/language";
import { linter } from "@codemirror/lint";
import { type Extension, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin } from "@codemirror/view";
import { hoverReader } from "../editor.ts";
import type { LspSession } from "../lsp-session.ts";
import { actionsExtension } from "./actions.ts";
import { panelField } from "./panel.ts";
import { completionExtension } from "./completion.ts";
import { hoverExtension, hoverTextAtCursor } from "./hover.ts";
import { linkOf, linkPlugin, offsetOf, positionOf, sessionSetup } from "./link.ts";
import { signatureExtension } from "./signature.ts";
import { hintsExtension, tokensExtension } from "./tokens.ts";

export { hoverTextAtCursor } from "./hover.ts";
export { runCommand } from "./actions.ts";
export { linkOf, offsetOf, positionOf };

/** What `capable.ts` is handed (it imports none of it). */
export const capableDeps = {
  cm: {
    Decoration,
    EditorView,
    RangeSetBuilder,
    StateEffect,
    StateField,
    ViewPlugin,
    codeFolding,
    foldKeymap,
    foldService,
    keymap,
  },
  link: { linkOf, offsetOf, positionOf, sessionSetup },
};

/** The features `disable` may name that the session's extensions draw. */
export type SessionFeature =
  | "semantic-tokens"
  | "signature-help"
  | "inlay-hints"
  | "completion"
  | "hover"
  | "definition"
  | "format"
  | "rename"
  | "references"
  | "highlight"
  | "folding"
  | "code-actions";

/** The extensions of an editor whose document the session owns; `codeStart` is where the reader's code begins. */
export function sessionExtensions(
  session: LspSession,
  codeStart: number,
  disable: ReadonlySet<string>,
): Extension {
  return [
    // Diagnostics come from the session, not from a source: this holds the lint state, so that
    // lowering the rung (the compartment emptied) takes the underlines with it.
    linter(null),
    sessionSetup.of({ session, codeStart }),
    linkPlugin,
    hoverReader.of(hoverTextAtCursor),
    disable.has("completion") ? [] : completionExtension,
    disable.has("hover") ? [] : hoverExtension,
    actionsExtension(disable),
    panelField,
    disable.has("signature-help") ? [] : signatureExtension,
    disable.has("semantic-tokens") ? [] : tokensExtension,
    disable.has("inlay-hints") ? [] : hintsExtension,
  ];
}
