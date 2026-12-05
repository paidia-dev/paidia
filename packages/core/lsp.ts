/**
 * An engine's language-server client for the editor: one `LSPClient` per
 * engine, shared by every playground of that language on the page (each
 * editor takes `client.plugin(uri)`). It advertises the item kinds this host
 * renders (docs/protocol.md §4.1), and sanitises the server's Markdown.
 */
import { LSPClient, serverDiagnostics } from "@codemirror/lsp-client";
import { KINDS, PROTOCOL_VERSION } from "../protocol/index.ts";
import { semanticTokens } from "./semantic-tokens.ts";
import { inlayHints } from "./inlay-hints.ts";
import { loadMarked } from "./editor/marked.ts";
import {
  HOST_FEATURES_NAMED,
  htmlOf,
  toNodes,
  type Transport,
  withLocale,
} from "../kernel/index.ts";

/** A client on the kernel's transport for the engine (`Connection.transport`), once it is active. */
export function languageClient(
  transport: Transport,
  options: { timeoutMs?: number; locale?: string; foreign?: () => boolean } = {},
): LSPClient {
  // The client renders a server's Markdown synchronously: fetch the parser now, while the
  // server starts, rather than with the editor (./editor/marked.ts).
  void loadMarked();
  return new LSPClient({
    timeout: options.timeoutMs ?? 30_000,
    // The library sets the string as HTML itself (until D114): the kernel's nodes, serialised.
    sanitizeHTML: (html) => htmlOf(toNodes(html, { foreign: options.foreign?.() === true })),
    extensions: [
      // The editor adds completion, hover, signature help and its own marks, each unless `disable` names it.
      serverDiagnostics(),
      semanticTokens(),
      inlayHints(),
      {
        clientCapabilities: {
          experimental: {
            playground: {
              version: PROTOCOL_VERSION,
              kinds: Object.keys(KINDS),
              features: [...HOST_FEATURES_NAMED],
            },
          },
        },
      },
    ],
  }).connect(withLocale(transport, options.locale));
}
