/**
 * The editor as a client of the language-server session (docs/plan.md D85):
 * one extension that links a view to a session and adds each feature the
 * session serves, unless `disable` names it (highlights and folding, which only some servers
 * serve, are `capable.ts`, loaded by the `lsp` feature). The `full` rung's code (D114), a
 * chunk of its own, loaded only when the playground has a server.
 */
import type { Extension } from "@codemirror/state";
import type { EditorAid } from "../data/attributes.ts";
import { hoverReader } from "./editor.ts";
import type { LspSession } from "./lsp-session.ts";
import { actionsExtension } from "./editor/actions.ts";
import { panelField } from "./editor/panel.ts";
import { completionExtension } from "./editor/completion.ts";
import { hoverExtension, hoverTextAtCursor } from "./editor/hover.ts";
import { linkPlugin, sessionOf } from "./editor/link.ts";
import { broughtExtension } from "./editor/brought.ts";
import { placesExtension } from "./editor/places.ts";
import { signatureExtension } from "./editor/signature.ts";
import { hintsExtension, tokensExtension } from "./editor/tokens.ts";

export { runCommand, sayRefused } from "./editor/actions.ts";

/** The extensions of an editor whose document the session owns. */
export function sessionExtensions(session: LspSession, disable: ReadonlySet<EditorAid>): Extension {
  return [
    sessionOf.of(session),
    linkPlugin,
    hoverReader.of(hoverTextAtCursor),
    disable.has("completion") ? [] : completionExtension,
    disable.has("hover") ? [] : hoverExtension,
    actionsExtension(disable),
    panelField,
    disable.has("signature-help") ? [] : signatureExtension,
    // After the signature, which takes Escape first.
    disable.has("completion") ? [] : [placesExtension, broughtExtension],
    disable.has("semantic-tokens") || disable.has("syntax-highlighting") ? [] : tokensExtension,
    disable.has("inlay-hints") ? [] : hintsExtension,
  ];
}
