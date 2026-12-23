/**
 * The editor as a client of the language-server session (docs/plan.md D85):
 * one extension that links a view to a session and adds each feature the
 * session serves, unless `disable` names it (highlights and folding, which only some servers
 * serve, are `capable.ts`, loaded by the `lsp` feature). The `full` rung's code (D114): its
 * entry is `../editor-lsp.ts`, loaded only when the playground has a server.
 */
import type { Extension } from "@codemirror/state";
import type { EditorFeature } from "../../data/attributes.ts";
import { hoverReader } from "../editor.ts";
import type { LspSession } from "../lsp-session.ts";
import { actionsExtension } from "./actions.ts";
import { panelField } from "./panel.ts";
import { completionExtension } from "./completion.ts";
import { hoverExtension, hoverTextAtCursor } from "./hover.ts";
import { linkPlugin, sessionSetup } from "./link.ts";
import { placesExtension } from "./places.ts";
import { signatureExtension } from "./signature.ts";
import { hintsExtension, tokensExtension } from "./tokens.ts";

export { hoverTextAtCursor } from "./hover.ts";
export { runCommand } from "./actions.ts";

/** The features `disable` may name that the session's extensions draw: all of its words. */
export type SessionFeature = EditorFeature;

/** The extensions of an editor whose document the session owns; `codeStart` is where the reader's code begins. */
export function sessionExtensions(
  session: LspSession,
  codeStart: number,
  disable: ReadonlySet<EditorFeature>,
): Extension {
  return [
    sessionSetup.of({ session, codeStart }),
    linkPlugin,
    hoverReader.of(hoverTextAtCursor),
    disable.has("completion") ? [] : completionExtension,
    disable.has("hover") ? [] : hoverExtension,
    actionsExtension(disable),
    panelField,
    disable.has("signature-help") ? [] : signatureExtension,
    // After the signature, which takes Escape first.
    disable.has("completion") ? [] : placesExtension,
    disable.has("semantic-tokens") ? [] : tokensExtension,
    disable.has("inlay-hints") ? [] : hintsExtension,
  ];
}
