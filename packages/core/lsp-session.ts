/**
 * The language-server session (docs/plan.md D85): the model's own client for
 * one engine's server, and the document it keeps open there. The editor is a
 * client of it, not its owner, so every query works with no editor and no
 * element.
 *
 * - `LspConnection`: one per engine connection. `initialize` (with the host's
 *   features and the page's locale, D84) and `initialized`, the server's capabilities, `publishDiagnostics` routed to the document it
 *   names, and the answers to the server's own requests (progress, configuration,
 *   registration, `workspace/applyEdit` for this host's documents only).
 * - `LspSession`: one per document. `didOpen` when it is made, `didChange` (full
 *   or ranged, as the server asks) once the text settles or a query needs it,
 *   `didClose` when closed; its diagnostics with the version they are for, and
 *   the queries (`hover`, `completion`, `signatureHelp`, `definition`,
 *   `references`, `highlights`, `foldingRanges`, `inlayHints`, `codeActions`,
 *   `format`, `rename`, `semanticTokens`), each asking only what the server
 *   offers, each timed.
 *
 * No CodeMirror and no DOM: it runs under Node, in a worker and on a page. On a page it
 * speaks through the kernel's connection (D111): `initialize` through `Connection.lsp`, the
 * queries through its link (a closed list), each document's sync through its own
 * playground's `Connection.sync`. Under Node, a JSON-RPC client on a channel does all three
 * (`kernel/node.ts`'s `initializeOver`). After a restart the engine replays `initialize` and
 * the open documents from what passed through its channel, so the session sends nothing
 * again. Answers are validated (`queries/shape.ts`) before they leave.
 */
import { ErrorCodes, isLocaleTag, KINDS, PROTOCOL_VERSION } from "../protocol/index.ts";
import type { Position, Range } from "../protocol/index.ts";
import { offsetAt } from "../protocol/text.ts";
import {
  type DocumentSync,
  HOST_FEATURES_NAMED,
  type QueryMethod,
  type QueryNotification,
  RpcError,
} from "../kernel/index.ts";
import { diffText } from "./changes.ts";
import { positionOf } from "./code-range.ts";
import { type Capabilities, capabilitiesOf, NO_CAPABILITIES } from "./queries/capabilities.ts";
import * as shape from "./queries/shape.ts";

export type {
  CodeAction,
  CompletionAnswer,
  CompletionItem,
  FoldingRange,
  Highlight,
  HoverAnswer,
  InlayHintAnswer,
  Location,
  Markup,
  PrepareRename,
  SemanticToken,
  SignatureAnswer,
  TextEdit,
  WorkspaceEdit,
} from "./queries/shape.ts";

export { type Capabilities, capabilitiesOf, NO_CAPABILITIES };

type Obj = Record<string, unknown>;

const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null ? (value as Obj) : undefined;

/** What this host tells a server it can do (LSP's `ClientCapabilities`). */
function clientCapabilities(): Obj {
  const markdown = ["markdown", "plaintext"];
  return {
    general: { positionEncodings: ["utf-16"] },
    textDocument: {
      synchronization: { dynamicRegistration: false, didSave: false },
      publishDiagnostics: { versionSupport: true, relatedInformation: false },
      hover: { dynamicRegistration: false, contentFormat: markdown },
      completion: {
        dynamicRegistration: false,
        completionItem: { snippetSupport: false, documentationFormat: markdown },
        contextSupport: true,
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
    workspace: { applyEdit: true, workspaceEdit: { documentChanges: true } },
    window: { workDoneProgress: false },
    experimental: {
      playground: {
        version: PROTOCOL_VERSION,
        kinds: Object.keys(KINDS),
        features: [...HOST_FEATURES_NAMED],
      },
    },
  };
}

/** What the session needs of a server: its queries, its own messages, and (under Node) document sync. */
export interface LspLink {
  request<T = unknown>(
    method: QueryMethod,
    params?: unknown,
    options?: { timeoutMs?: number },
  ): { readonly result: Promise<T>; cancel(): void };
  notify(method: QueryNotification | DocumentSync["method"], params?: unknown): void;
  onNotification(method: string, handler: (params: unknown) => void): () => void;
  onRequest(method: string, handler: (params: unknown) => unknown): void;
  close(reason?: string): void;
}

/**
 * Sends `initialize` with `params`, then `initialized`; gives the server's answer and the link
 * its queries go through. `timeoutMs` is how long the server may take to answer.
 */
export type Initialize = (
  params: Record<string, unknown>,
  timeoutMs: number,
) => Promise<{ result: unknown; link: LspLink }>;

export interface ConnectionOptions {
  /** How long a request may take before it fails with `Timeout` (default 30 s). */
  timeoutMs?: number;
  /** Sent as `initializationOptions`. */
  initializationOptions?: unknown;
  /**
   * The language the page shows its interface in (D81), sent as LSP's
   * `initialize.locale` (D84). A value that is not a language tag is not sent.
   */
  locale?: string;
}

/** The server's connection, once initialized. */
export class LspConnection {
  readonly link: LspLink;
  readonly capabilities: Capabilities;
  /** The server's own capabilities object, for what `Capabilities` does not say. */
  readonly server: Obj;
  readonly timeoutMs: number;
  readonly #sessions = new Map<string, LspSession>();
  #closed = false;

  private constructor(link: LspLink, server: Obj, timeoutMs: number) {
    this.link = link;
    const client = link;
    this.server = server;
    this.capabilities = capabilitiesOf(server);
    this.timeoutMs = timeoutMs;
    client.onNotification("textDocument/publishDiagnostics", (params) => {
      const p = obj(params);
      const uri = typeof p?.["uri"] === "string" ? p["uri"] : undefined;
      const session = uri === undefined ? undefined : this.#sessions.get(uri);
      if (!p || !session) return;
      const version = typeof p["version"] === "number" ? p["version"] : undefined;
      session.received(shape.diagnostics(p["diagnostics"]), version);
    });
    // The server's requests: none of these needs the reader, and none may do more than it says.
    client.onRequest("window/workDoneProgress/create", () => null);
    client.onRequest("client/registerCapability", () => null);
    client.onRequest("client/unregisterCapability", () => null);
    client.onRequest("window/showMessageRequest", () => null);
    client.onRequest("workspace/workspaceFolders", () => null);
    client.onRequest("workspace/configuration", (params) => {
      const items = obj(params)?.["items"];
      return Array.isArray(items) ? items.map(() => null) : [];
    });
    client.onRequest("workspace/applyEdit", (params) => this.#applyEdit(params));
  }

  /** Initializes a server with this host's capabilities (`initialize` gives its answer and link). */
  static async start(
    initialize: Initialize,
    options: ConnectionOptions = {},
  ): Promise<LspConnection> {
    const timeoutMs = options.timeoutMs ?? 30_000;
    const { result, link } = await initialize(
      {
        processId: null,
        rootUri: null,
        ...(isLocaleTag(options.locale) ? { locale: options.locale } : {}),
        capabilities: clientCapabilities(),
        ...(options.initializationOptions === undefined
          ? {}
          : { initializationOptions: options.initializationOptions }),
      },
      Math.max(timeoutMs, 120_000),
    );
    return new LspConnection(link, obj(obj(result)?.["capabilities"]) ?? {}, timeoutMs);
  }

  /**
   * Opens `uri` with `text` and returns its session. `sync` sends the document's `didOpen`,
   * `didChange` and `didClose` (on a page: its playground's admitted `Connection.sync`);
   * by default they go through the link, as under Node.
   */
  open(
    uri: string,
    languageId: string,
    text: string,
    sync?: (message: DocumentSync) => void,
  ): LspSession {
    const old = this.#sessions.get(uri);
    if (old) old.close();
    const session = new LspSession(
      this,
      uri,
      languageId,
      text,
      sync ?? ((message) => this.link.notify(message.method, message.params)),
    );
    this.#sessions.set(uri, session);
    return session;
  }

  /** @internal Forgets a closed session. */
  forget(session: LspSession): void {
    if (this.#sessions.get(session.uri) === session) this.#sessions.delete(session.uri);
  }

  #applyEdit(params: unknown): { applied: boolean; failureReason?: string } {
    const edit = shape.workspaceEdit(obj(params)?.["edit"]);
    if (!edit || edit.unsupported) return { applied: false, failureReason: "unsupported edit" };
    const uris = Object.keys(edit.changes);
    const sessions = uris.map((u) => this.#sessions.get(u));
    // Edits apply to this host's documents only; anything else is refused whole.
    if (uris.length === 0 || sessions.some((s) => !s?.applier))
      return { applied: false, failureReason: "only this document may be edited" };
    for (const [i, uri] of uris.entries())
      if (!(sessions[i] as LspSession).applier?.(edit.changes[uri] as shape.TextEdit[]))
        return { applied: false };
    return { applied: true };
  }

  get closed(): boolean {
    return this.#closed;
  }

  /** Rejects what waits and sends nothing more (the engine stopped). */
  close(): void {
    this.#closed = true;
    for (const s of [...this.#sessions.values()]) s.detach();
    this.#sessions.clear();
    this.link.close("the language server connection closed");
  }
}

/** How long, after the last change, a server that gives no version is waited for (ms). */
export const SETTLE_MS = 1000;
/** How long the text may sit before `didChange` goes out without a query asking (ms). */
const FLUSH_MS = 100;

export interface SessionDiagnostics {
  items: shape.DiagnosticAnswer[];
  /** The document version they are for; none when the server omits it. */
  version: number | undefined;
}

export class LspSession {
  readonly uri: string;
  readonly languageId: string;
  readonly #connection: LspConnection;
  readonly #sync: (message: DocumentSync) => void;
  #text: string;
  #sent: string;
  #version = 1;
  #sentAt = Date.now();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closed = false;
  #diagnostics: SessionDiagnostics = { items: [], version: undefined };
  readonly #diagnosticListeners = new Set<(d: SessionDiagnostics) => void>();
  readonly #sentListeners = new Set<(version: number, text: string) => void>();
  /** @internal Applies edits to this document when the server asks (`workspace/applyEdit`). */
  applier: ((edits: shape.TextEdit[]) => boolean) | undefined;
  /** Whether the server's Markdown is text: a foreign package, or a foreign document (D115). The model sets it. */
  foreignMarkup: () => boolean = () => false;

  /** @internal Made by `LspConnection.open`. */
  constructor(
    connection: LspConnection,
    uri: string,
    languageId: string,
    text: string,
    sync: (message: DocumentSync) => void,
  ) {
    this.#connection = connection;
    this.#sync = sync;
    this.uri = uri;
    this.languageId = languageId;
    this.#text = text;
    this.#sent = text;
    sync({
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId, version: 1, text } },
    });
  }

  get capabilities(): Capabilities {
    return this.#connection.capabilities;
  }

  /** The text as last given (`update`); the server may not have it yet. */
  get text(): string {
    return this.#text;
  }

  /** The version the server last heard. */
  get version(): number {
    return this.#version;
  }

  /** The text the server last heard. */
  get sentText(): string {
    return this.#sent;
  }

  get closed(): boolean {
    return this.#closed;
  }

  /** The server has the whole of `text` and nothing is waiting to be sent. */
  get synced(): boolean {
    return this.#text === this.#sent;
  }

  get diagnostics(): SessionDiagnostics {
    return this.#diagnostics;
  }

  /** Calls `listener` whenever the server gives diagnostics for this document. */
  onDiagnostics(listener: (d: SessionDiagnostics) => void): () => void {
    this.#diagnosticListeners.add(listener);
    return () => this.#diagnosticListeners.delete(listener);
  }

  /** Calls `listener` each time a version goes to the server, with the text it holds. */
  onSent(listener: (version: number, text: string) => void): () => void {
    this.#sentListeners.add(listener);
    return () => this.#sentListeners.delete(listener);
  }

  /** The document is `text` now; the server hears it soon, or at once with the next query. */
  update(text: string): void {
    if (this.#closed || text === this.#text) return;
    this.#text = text;
    if (this.#timer === undefined) this.#timer = setTimeout(() => this.flush(), FLUSH_MS);
  }

  /** Sends what the server has not heard. */
  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#closed || this.#text === this.#sent) return;
    const sync = this.#connection.server["textDocumentSync"];
    const kind = typeof sync === "number" ? sync : obj(sync)?.["change"];
    const before = this.#sent;
    const after = this.#text;
    const [change] = diffText(before, after);
    const content =
      kind === 2 && change
        ? [
            {
              range: {
                start: positionOf(before, change.from),
                end: positionOf(before, change.to),
              },
              text: change.insert,
            },
          ]
        : [{ text: after }];
    this.#version++;
    this.#sent = after;
    this.#sentAt = Date.now();
    this.#sync({
      method: "textDocument/didChange",
      params: { textDocument: { uri: this.uri, version: this.#version }, contentChanges: content },
    });
    for (const listener of [...this.#sentListeners]) listener(this.#version, after);
  }

  /** @internal The server's diagnostics, from the connection. */
  received(items: shape.DiagnosticAnswer[], version: number | undefined): void {
    if (this.#closed || (version !== undefined && version > this.#version)) return;
    this.#diagnostics = { items, version };
    for (const listener of [...this.#diagnosticListeners]) listener(this.#diagnostics);
  }

  /**
   * The server's diagnostics for the document as it is now: once it publishes
   * for the current version, or, for a server that gives no version, one
   * second after the last change.
   */
  diagnosticsSettled(options: { signal?: AbortSignal } = {}): Promise<SessionDiagnostics> {
    this.flush();
    const version = this.#version;
    const { signal } = options;
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let off = () => {};
      const finish = (action: () => void) => {
        clearTimeout(timer);
        off();
        signal?.removeEventListener("abort", aborted);
        action();
      };
      const aborted = () =>
        finish(() => reject(signal?.reason ?? new DOMException("aborted", "AbortError")));
      if (signal?.aborted) return aborted();
      signal?.addEventListener("abort", aborted, { once: true });
      const current = (d: SessionDiagnostics) => d.version !== undefined && d.version >= version;
      if (current(this.#diagnostics)) return finish(() => resolve(this.#diagnostics));
      off = this.onDiagnostics((d) => {
        if (current(d)) finish(() => resolve(d));
      });
      timer = setTimeout(
        () => finish(() => resolve(this.#diagnostics)),
        Math.max(0, this.#sentAt + SETTLE_MS - Date.now()),
      );
    });
  }

  /** Sends a request about this document, after the server has its text. */
  async #ask(method: QueryMethod, params: Obj, capable: boolean): Promise<unknown> {
    if (this.#closed || this.#connection.closed || !capable) return undefined;
    this.flush();
    try {
      return await this.#connection.link.request(
        method,
        { textDocument: { uri: this.uri }, ...params },
        { timeoutMs: this.#connection.timeoutMs },
      ).result;
    } catch (error) {
      // The document moved on, or the server gave up on it: nothing to say, not a failure.
      if (
        error instanceof RpcError &&
        (error.code === ErrorCodes.ContentModified || error.code === ErrorCodes.RequestCancelled)
      )
        return undefined;
      throw error;
    }
  }

  /** Whether the answer a query got is for the document as it stands (nothing was typed meanwhile). */
  isCurrent(version: number): boolean {
    return !this.#closed && version === this.#version && this.synced;
  }

  async hover(at: Position): Promise<shape.HoverAnswer | null> {
    return shape.hover(
      await this.#ask("textDocument/hover", { position: at }, this.capabilities.hover),
    );
  }

  async completion(
    at: Position,
    context: { triggerCharacter?: string; explicit?: boolean } = {},
  ): Promise<shape.CompletionAnswer> {
    const raw = await this.#ask(
      "textDocument/completion",
      {
        position: at,
        context:
          context.triggerCharacter !== undefined
            ? { triggerKind: 2, triggerCharacter: context.triggerCharacter }
            : { triggerKind: 1 },
      },
      this.capabilities.completion,
    );
    return shape.completion(raw);
  }

  /** The characters after which completion or signature help opens by itself. */
  triggerCharacters(of: "completion" | "signatureHelp"): string[] {
    const provider = obj(
      this.#connection.server[of === "completion" ? "completionProvider" : "signatureHelpProvider"],
    );
    const chars = [
      ...(Array.isArray(provider?.["triggerCharacters"]) ? provider["triggerCharacters"] : []),
      ...(of === "signatureHelp" && Array.isArray(provider?.["retriggerCharacters"])
        ? provider["retriggerCharacters"]
        : []),
    ];
    return chars.filter((c): c is string => typeof c === "string");
  }

  async signatureHelp(
    at: Position,
    context: { triggerCharacter?: string; retrigger?: boolean } = {},
  ): Promise<shape.SignatureAnswer | null> {
    const raw = await this.#ask(
      "textDocument/signatureHelp",
      {
        position: at,
        context: {
          triggerKind: context.triggerCharacter !== undefined ? 2 : 1,
          isRetrigger: context.retrigger ?? false,
          ...(context.triggerCharacter !== undefined
            ? { triggerCharacter: context.triggerCharacter }
            : {}),
        },
      },
      this.capabilities.signatureHelp,
    );
    return shape.signatureHelp(raw);
  }

  async definition(at: Position): Promise<shape.Location[]> {
    return shape.locations(
      await this.#ask("textDocument/definition", { position: at }, this.capabilities.definition),
    );
  }

  async references(at: Position, includeDeclaration = true): Promise<shape.Location[]> {
    return shape.locations(
      await this.#ask(
        "textDocument/references",
        { position: at, context: { includeDeclaration } },
        this.capabilities.references,
      ),
    );
  }

  async highlights(at: Position): Promise<shape.Highlight[]> {
    return shape.highlights(
      await this.#ask(
        "textDocument/documentHighlight",
        { position: at },
        this.capabilities.highlight,
      ),
    );
  }

  async foldingRanges(): Promise<shape.FoldingRange[]> {
    return shape.foldingRanges(
      await this.#ask("textDocument/foldingRange", {}, this.capabilities.folding),
    );
  }

  /** The hints over `range` (all the document by default), and the version they are for. */
  async inlayHints(range?: Range): Promise<{ hints: shape.InlayHintAnswer[]; version: number }> {
    this.flush();
    const whole = {
      start: { line: 0, character: 0 },
      end: positionOf(this.#sent, this.#sent.length),
    };
    const raw = await this.#ask(
      "textDocument/inlayHint",
      { range: range ?? whole },
      this.capabilities.inlayHints,
    );
    return { hints: shape.inlayHints(raw), version: this.#version };
  }

  async codeActions(
    range: Range,
    options: { only?: readonly string[] } = {},
  ): Promise<shape.CodeAction[]> {
    const here = this.#diagnostics.items.filter((d) => overlaps(d.range, range));
    const raw = await this.#ask(
      "textDocument/codeAction",
      {
        range,
        context: {
          diagnostics: here,
          ...(options.only ? { only: [...options.only] } : {}),
        },
      },
      this.capabilities.codeActions,
    );
    const actions = shape.codeActions(raw);
    const resolvable =
      obj(this.#connection.server["codeActionProvider"])?.["resolveProvider"] === true;
    return Promise.all(
      actions.map(async (a) => {
        if (!a.needsResolve || !resolvable) return a;
        const resolved = shape.codeActions([
          await this.#connection.link
            .request("codeAction/resolve", a.raw, { timeoutMs: this.#connection.timeoutMs })
            .result.catch(() => undefined),
        ])[0];
        return resolved ? { ...resolved, needsResolve: false } : a;
      }),
    );
  }

  /** The edits to format the document, or just `range`; `version` is the document they are for. */
  async format(range?: Range): Promise<{ edits: shape.TextEdit[]; version: number } | null> {
    this.flush();
    const version = this.#version;
    const caps = this.capabilities;
    const options = { tabSize: 2, insertSpaces: true };
    const raw = range
      ? await this.#ask("textDocument/rangeFormatting", { range, options }, caps.rangeFormat)
      : await this.#ask("textDocument/formatting", { options }, caps.format);
    if (raw === undefined || raw === null) return null;
    return { edits: shape.textEdits(raw), version };
  }

  /**
   * Whether the symbol at `at` may be renamed, and the range and name to start from: `{}` leaves
   * both to the host (a server with no prepare step), null when the server refuses.
   */
  async prepareRename(at: Position): Promise<shape.PrepareRename | null> {
    this.flush();
    if (!this.capabilities.rename) return null;
    if (obj(this.#connection.server["renameProvider"])?.["prepareProvider"] !== true) return {};
    return shape.prepareRename(
      await this.#ask("textDocument/prepareRename", { position: at }, true),
    );
  }

  /** The edit that renames the symbol at `at`; null when the server refuses or there is no symbol. */
  async rename(
    at: Position,
    newName: string,
  ): Promise<{ edit: shape.WorkspaceEdit; version: number } | null> {
    this.flush();
    const version = this.#version;
    if ((await this.prepareRename(at)) === null) return null;
    const raw = await this.#ask(
      "textDocument/rename",
      { position: at, newName },
      this.capabilities.rename,
    );
    const edit = shape.workspaceEdit(raw);
    return edit ? { edit, version } : null;
  }

  /** The server's tokens for the whole document, with the version they are for. */
  async semanticTokens(): Promise<{ tokens: shape.SemanticToken[]; version: number } | null> {
    this.flush();
    const version = this.#version;
    const provider = obj(this.#connection.server["semanticTokensProvider"]);
    const legend = obj(provider?.["legend"])?.["tokenTypes"];
    if (!Array.isArray(legend)) return null;
    const raw = await this.#ask(
      "textDocument/semanticTokens/full",
      {},
      this.capabilities.semanticTokens,
    );
    if (raw === undefined || raw === null) return null;
    return { tokens: shape.semanticTokens(raw, legend.map(String)), version };
  }

  /** The edits of a workspace edit that fall in this document; null if it touches any other or is not text only. */
  editsFor(edit: shape.WorkspaceEdit): shape.TextEdit[] | null {
    if (edit.unsupported) return null;
    const uris = Object.keys(edit.changes);
    if (uris.length === 0 || uris.some((u) => u !== this.uri)) return null;
    return edit.changes[this.uri] ?? null;
  }

  /** The offsets of an LSP range in the text the server last heard. */
  offsets(range: Range): { from: number; to: number } {
    return {
      from: offsetAt(this.#sent, range.start),
      to: offsetAt(this.#sent, range.end),
    };
  }

  /** Stops sending: the connection went away or the document was closed elsewhere. */
  detach(): void {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  /** Tells the server the document is closed. */
  close(): void {
    if (this.#closed) return;
    this.detach();
    this.#connection.forget(this);
    if (!this.#connection.closed)
      this.#sync({ method: "textDocument/didClose", params: { textDocument: { uri: this.uri } } });
  }
}

function overlaps(a: Range, b: Range): boolean {
  const before = (p: Position, q: Position) =>
    p.line < q.line || (p.line === q.line && p.character <= q.character);
  return before(a.start, b.end) && before(b.start, a.end);
}
