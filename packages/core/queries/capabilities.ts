/**
 * What a language server answers (docs/plan.md D85), read from its
 * `initialize` result. Small and apart from the session, so that the model
 * can carry it in its snapshot without loading the session.
 */

/** What the server answers now (the snapshot's `capabilities`): every one false until it is ready. */
export interface Capabilities {
  hover: boolean;
  completion: boolean;
  signatureHelp: boolean;
  definition: boolean;
  references: boolean;
  /** The places in the document that say the name at the cursor: by the server's highlights, else by its references. */
  highlight: boolean;
  folding: boolean;
  inlayHints: boolean;
  codeActions: boolean;
  format: boolean;
  rangeFormat: boolean;
  rename: boolean;
  semanticTokens: boolean;
}

export const NO_CAPABILITIES: Readonly<Capabilities> = Object.freeze({
  hover: false,
  completion: false,
  signatureHelp: false,
  definition: false,
  references: false,
  highlight: false,
  folding: false,
  inlayHints: false,
  codeActions: false,
  format: false,
  rangeFormat: false,
  rename: false,
  semanticTokens: false,
});

type Obj = Record<string, unknown>;

const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null ? (value as Obj) : undefined;

/** Whether an `initialize` result's `capabilities` object announces `key`. */
export function announces(server: unknown, key: string): boolean {
  const value = obj(server)?.[key];
  return value !== undefined && value !== false && value !== null;
}

/** The capabilities an `initialize` result's `capabilities` object announces. */
export function capabilitiesOf(server: unknown): Capabilities {
  const c = obj(server) ?? {};
  const has = (key: string) => announces(c, key);
  const tokens = obj(c["semanticTokensProvider"]);
  return {
    hover: has("hoverProvider"),
    completion: has("completionProvider"),
    signatureHelp: has("signatureHelpProvider"),
    definition: has("definitionProvider"),
    references: has("referencesProvider"),
    highlight: has("documentHighlightProvider") || has("referencesProvider"),
    folding: has("foldingRangeProvider"),
    inlayHints: has("inlayHintProvider"),
    codeActions: has("codeActionProvider"),
    format: has("documentFormattingProvider"),
    rangeFormat: has("documentRangeFormattingProvider"),
    rename: has("renameProvider"),
    semanticTokens: !!tokens && tokens["full"] !== undefined && tokens["full"] !== false,
  };
}
