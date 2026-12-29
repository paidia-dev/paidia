/**
 * What a page tells a language server it can do (docs/plan.md D85): the one place that says it. The
 * session sends it, and so do the conformance kit and `startPackage`, so that a check gets the answers a
 * reader gets: a server that obeys its client sends a snippet only to one that takes it.
 */
import { PAGE_KINDS, PROTOCOL_VERSION } from "../../protocol/index.ts";

/**
 * A page's `ClientCapabilities`. `features`: the host features (`docs/protocol.md` §4.1) that the caller
 * serves; without them it names none, and the kernel does. `kinds`: those that it can show, a page's by default.
 */
export function clientCapabilities(
  features?: readonly string[],
  kinds: readonly string[] = PAGE_KINDS,
): Record<string, unknown> {
  const markdown = ["markdown", "plaintext"];
  return {
    general: { positionEncodings: ["utf-16"] },
    textDocument: {
      synchronization: { dynamicRegistration: false, didSave: false },
      publishDiagnostics: {
        versionSupport: true,
        codeDescriptionSupport: true,
        tagSupport: { valueSet: [1, 2] },
        relatedInformation: true,
      },
      hover: { dynamicRegistration: false, contentFormat: markdown },
      completion: {
        dynamicRegistration: false,
        completionItem: {
          snippetSupport: true,
          insertTextModeSupport: { valueSet: [1, 2] },
          documentationFormat: markdown,
          // Not `detail`: the list shows it, so it comes with the list.
          resolveSupport: { properties: ["documentation", "additionalTextEdits"] },
        },
        contextSupport: true,
        // An item that does not say is indented as the line it goes into (LSP's `adjustIndentation`).
        insertTextMode: 2,
      },
      signatureHelp: {
        dynamicRegistration: false,
        contextSupport: true,
        signatureInformation: {
          documentationFormat: markdown,
          parameterInformation: { labelOffsetSupport: true },
          activeParameterSupport: true,
        },
      },
      definition: { dynamicRegistration: false, linkSupport: true },
      references: { dynamicRegistration: false },
      documentHighlight: { dynamicRegistration: false },
      foldingRange: { dynamicRegistration: false, lineFoldingOnly: false },
      inlayHint: { dynamicRegistration: false },
      codeAction: {
        dynamicRegistration: false,
        isPreferredSupport: true,
        resolveSupport: { properties: ["edit"] },
        codeActionLiteralSupport: {
          codeActionKind: { valueSet: ["", "quickfix", "refactor", "source"] },
        },
      },
      formatting: { dynamicRegistration: false },
      rangeFormatting: { dynamicRegistration: false },
      rename: { dynamicRegistration: false, prepareSupport: true },
      semanticTokens: {
        dynamicRegistration: false,
        requests: { full: true },
        tokenTypes: [
          "namespace",
          "type",
          "class",
          "enum",
          "interface",
          "struct",
          "typeParameter",
          "parameter",
          "variable",
          "property",
          "enumMember",
          "event",
          "function",
          "method",
          "macro",
          "keyword",
          "modifier",
          "comment",
          "string",
          "number",
          "regexp",
          "operator",
          "decorator",
        ],
        tokenModifiers: [],
        formats: ["relative"],
      },
    },
    workspace: {
      applyEdit: true,
      workspaceEdit: { documentChanges: true },
      textDocumentContent: { dynamicRegistration: false },
    },
    window: { workDoneProgress: false },
    experimental: {
      playground: {
        version: PROTOCOL_VERSION,
        kinds: [...kinds],
        ...(features ? { features } : {}),
      },
    },
  };
}
