/**
 * The language-server session (docs/plan.md D85): the model's own client for
 * one engine's server, and the document it keeps open there. The editor is a
 * client of it, not its owner, so every query works with no editor and no
 * element.
 *
 * - `LspConnection`: one per engine. `initialize` (with the host's features and the page's
 *   locale, D84), the server's capabilities, and the answers to the server's own requests
 *   (progress, configuration, registration, `workspace/applyEdit`, which edits only a document
 *   while the server holds its current text) through each connection it speaks through, whether
 *   a document is open or not.
 * - `LspSession`: one per document. `didOpen` when it is made, `didChange` (full
 *   or ranged, as the server asks) once the text settles or a query needs it,
 *   `didClose` when closed; a text the kernel held back (D115) stays unsent and goes with the
 *   next sync that passes; its diagnostics with the version they are for, the edits the
 *   server applies to it, and the queries (`hover`, `completion`, `signatureHelp`, `definition`,
 *   `references`, `highlights`, `foldingRanges`, `inlayHints`, `codeActions`,
 *   `format`, `rename`, `semanticTokens`), each asking only what the server
 *   offers, each timed. The text may end with hidden text after the reader's code (D152,
 *   `hidden`): what the server says of it is not the editor's, so an answer there is left out.
 *   What an edit may change is not judged here (`queries/edits.ts`).
 *
 * No CodeMirror and no DOM: it runs under Node, in a worker and on a page. It speaks by the rows
 * of the protocol's table (D133) through an `LspLink`: on a page the document's own connection
 * to the kernel (D111), under Node a peer on a channel (`kernel/node.ts`'s `linkOver`). After a
 * restart the engine replays `initialize` and the open documents, so the session sends nothing
 * again. Answers are validated (`queries/shape.ts`) before they leave.
 */
import {
  type Deferred,
  ErrorCodes,
  isLocaleTag,
  METHOD,
  PAGE_KINDS,
  type PageRequest,
  PlaygroundError,
  type Position,
  PROTOCOL_VERSION,
  type Range,
} from "../protocol/index.ts";
import { is, unknown } from "../protocol/schema.ts";
import { offsetAt } from "../protocol/text.ts";
import { type Calls, type Disposer, type DocumentSync, RpcError } from "../kernel/index.ts";
import { diffText } from "./changes.ts";
import { positionOf } from "./code-range.ts";
import { type Capabilities, capabilitiesOf, NO_CAPABILITIES } from "./queries/capabilities.ts";
import * as shape from "./queries/shape.ts";
import { indented } from "./queries/snippet.ts";
import { tell } from "./tell.ts";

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

/**
 * What this host tells a server it can do (LSP's `ClientCapabilities`). The host features are
 * the kernel's to name, by what something serves (D141): the page lists none.
 */
function clientCapabilities(): Obj {
  const markdown = ["markdown", "plaintext"];
  return {
    general: { positionEncodings: ["utf-16"] },
    textDocument: {
      synchronization: { dynamicRegistration: false, didSave: false },
      publishDiagnostics: {
        versionSupport: true,
        codeDescriptionSupport: true,
        tagSupport: { valueSet: [1, 2] },
        relatedInformation: false,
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
      playground: { version: PROTOCOL_VERSION, kinds: [...PAGE_KINDS] },
    },
  };
}

/** What a session needs of a server: its queries, its own messages, its start and the document's sync. */
export interface LspLink extends Pick<Calls, "call" | "on"> {
  /** Sends `initialize` with `params`, then `initialized`; the server may take `timeoutMs` to answer. */
  initialize(
    params: Readonly<Record<string, unknown>>,
    timeoutMs: number,
  ): Promise<{ readonly capabilities?: Readonly<Record<string, unknown>> | undefined }>;
  /**
   * Tells the server the document's text; `false` when it was held back (a foreign text not
   * admitted, D115). `text` is the whole text the message leaves, none for a close.
   */
  sync(message: DocumentSync, text?: string): boolean;
}

/** What every question about the document may say beside its own. */
export interface Asked {
  /** Aborted once the answer is wanted no more: the server is told, and the answer is that there is none. */
  readonly signal?: AbortSignal;
}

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

/** The answer to an edit of a document this host does not hold. */
const notHeld = { applied: false, failureReason: "only this document may be edited" } as const;

/**
 * Serves the server's own requests on `link`: those about no document with the answers of a client
 * that has nothing to give (none needs the reader, and none may do more than it says), and
 * `applyEdit` by `edit`, which applies only to documents whose current text the server holds.
 */
function serveServer(
  link: LspLink,
  edit: (asked: unknown) => { applied: boolean; failureReason?: string },
): readonly Disposer[] {
  const nothing = () => null;
  return [
    link.on(METHOD.createProgress, nothing),
    link.on(METHOD.registerCapability, nothing),
    link.on(METHOD.unregisterCapability, nothing),
    link.on(METHOD.showMessageRequest, nothing),
    link.on(METHOD.workspaceFolders, nothing),
    link.on(METHOD.configuration, ({ items }) => items.map(nothing)),
    link.on(METHOD.applyEdit, (p) => edit(p.edit)),
  ];
}

/** The server's connection, once initialized. */
export class LspConnection {
  readonly capabilities: Capabilities;
  /** The server's own capabilities object, for what `Capabilities` does not say. */
  readonly server: Readonly<Obj>;
  readonly timeoutMs: number;
  /** The link it was started through. */
  readonly #link: LspLink;
  readonly #sessions = new Map<string, LspSession>();
  /**
   * What it serves of the server's own requests, once for each connection it speaks through (known
   * by its `on`), from `initialize` until `close()`: whether a document is open or not.
   */
  readonly #serving = new Map<LspLink["on"], readonly Disposer[]>();
  #closed = false;

  private constructor(link: LspLink, server: Readonly<Obj>, timeoutMs: number) {
    this.#link = link;
    this.server = server;
    this.capabilities = capabilitiesOf(server);
    this.timeoutMs = timeoutMs;
  }

  /** Initializes the server behind `link` with this host's capabilities. */
  static async start(link: LspLink, options: ConnectionOptions = {}): Promise<LspConnection> {
    const timeoutMs = options.timeoutMs ?? 30_000;
    // Served before `initialize`: a server may ask as soon as it has answered.
    let made: LspConnection | undefined;
    const serving = serveServer(link, (edit) => made?.applyEdit(edit) ?? notHeld);
    const answer = link.initialize(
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
    let capabilities: Readonly<Obj>;
    try {
      ({ capabilities = {} } = await answer);
    } catch (error) {
      for (const off of serving) off();
      throw error;
    }
    made = new LspConnection(link, capabilities, timeoutMs);
    made.#serving.set(link.on, serving);
    return made;
  }

  /**
   * Opens `uri` with `text` and returns its session, which speaks through `link`: on a page its own
   * playground's connection, by default the link the server was started through. A document `held`
   * already, which the page told the workers itself, is not opened: the text goes as its next version.
   */
  open(
    uri: string,
    languageId: string,
    text: string,
    link: LspLink = this.#link,
    held?: HeldDocument,
  ): LspSession {
    if (!this.#serving.has(link.on))
      this.#serving.set(
        link.on,
        serveServer(link, (edit) => this.applyEdit(edit)),
      );
    this.#sessions.get(uri)?.close();
    const session = new LspSession(this, uri, languageId, text, link, held);
    this.#sessions.set(uri, session);
    return session;
  }

  /** @internal Forgets a closed session. */
  forget(session: LspSession): void {
    if (this.#sessions.get(session.uri) === session) this.#sessions.delete(session.uri);
  }

  /** @internal The server's `workspace/applyEdit`, whichever session's link it came through. */
  applyEdit(asked: unknown): { applied: boolean; failureReason?: string } {
    const edit = shape.workspaceEdit(asked);
    if (!edit || edit.unsupported) return { applied: false, failureReason: "unsupported edit" };
    const uris = Object.keys(edit.changes);
    const sessions = uris.map((u) => this.#sessions.get(u));
    // Edits apply to this host's documents only, and only while the server holds a document's
    // current text: it edits nothing it never saw. Anything else is refused whole.
    if (uris.length === 0 || sessions.some((s) => !s?.applier || !s.synced)) return notHeld;
    // Nor what is not the reader's to change: then none of the documents is.
    const made = uris.map((uri, i) =>
      sessions[i]?.applier?.(edit.changes[uri] as shape.TextEdit[]),
    );
    if (made.some((apply) => !apply))
      return {
        applied: false,
        failureReason: "the edit reaches text that the reader may not change",
      };
    for (const apply of made) apply?.();
    return { applied: true };
  }

  get closed(): boolean {
    return this.#closed;
  }

  /** Nothing more is sent or served (the engine stopped). */
  close(): void {
    this.#closed = true;
    for (const s of [...this.#sessions.values()]) s.detach();
    this.#sessions.clear();
    for (const off of [...this.#serving.values()].flat()) off();
    this.#serving.clear();
  }
}

/** How long, after the last change, a server that gives no version is waited for (ms). */
export const SETTLE_MS = 1000;
/** How long the text may sit before `didChange` goes out without a query asking (ms). */
const FLUSH_MS = 100;

/** A document the workers hold: the text they last heard, and its version. */
export interface HeldDocument {
  readonly version: number;
  readonly text: string;
}

export interface SessionDiagnostics {
  items: shape.DiagnosticAnswer[];
  /** The document version they are for; none when the server omits it. */
  version: number | undefined;
}

export class LspSession {
  readonly uri: string;
  readonly languageId: string;
  readonly #connection: LspConnection;
  readonly #link: LspLink;
  /** What it serves of the server's messages: its diagnostics, until `detach()`. */
  readonly #serves: readonly Disposer[];
  #text: string;
  #sent: string;
  #version = 1;
  #sentAt = Date.now();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closed = false;
  #diagnostics: SessionDiagnostics = { items: [], version: undefined };
  readonly #diagnosticListeners = new Set<(d: SessionDiagnostics) => void>();
  readonly #sentListeners = new Set<(version: number, text: string) => void>();
  /**
   * @internal Applies edits to this document when the server asks (`workspace/applyEdit`), while
   * the server holds its current text (`synced`).
   */
  applier: ((edits: shape.TextEdit[]) => (() => void) | undefined) | undefined;
  /** Whether the server has the document: its `didOpen` was not held back. */
  #opened = false;
  /** Whether the server's Markdown is text: a foreign package, or a foreign document (D115). The model sets it. */
  foreignMarkup: () => boolean = () => false;
  /** What a fence of the server's Markdown calls the document's own language. The model sets it. */
  fenceLabels: readonly string[];
  /**
   * One step of indentation, two spaces by default: a tab of a completion's further lines, and what a
   * formatter is told. The model sets it.
   */
  indentUnit: string | undefined;
  /**
   * How many characters at the end of the text as last given the editor does not show: the hidden
   * text after the reader's code (D152), given with that text (`update`).
   */
  #hidden = 0;

  /** The text without the hidden end. */
  #shownText(): string {
    return this.#text.slice(0, this.#text.length - this.#hidden);
  }

  /** Where the text the editor shows ends, in the text as last given; none when it shows all. */
  #shownEnd(): Position | undefined {
    const hidden = this.#hidden;
    return hidden > 0 ? positionOf(this.#text, this.#text.length - hidden) : undefined;
  }

  /** Whether a place lies in the text the editor shows (its end included). */
  #shows(at: Position, end: Position | undefined = this.#shownEnd()): boolean {
    return (
      end === undefined ||
      at.line < end.line ||
      (at.line === end.line && at.character <= end.character)
    );
  }

  /** Whether every edit stays in the text the editor shows: none reaches the hidden text after it. */
  #showsAll(edits: readonly shape.TextEdit[]): boolean {
    const end = this.#shownEnd();
    return edits.every((e) => this.#shows(e.range.end, end));
  }

  /** The answer's ranges that start in the text the editor shows; none of the hidden text after it. */
  #shown<T>(items: readonly T[], at: (item: T) => Position): T[] {
    const end = this.#shownEnd();
    return items.filter((item) => this.#shows(at(item), end));
  }

  /** @internal Made by `LspConnection.open`. */
  constructor(
    connection: LspConnection,
    uri: string,
    languageId: string,
    text: string,
    link: LspLink,
    held?: HeldDocument,
  ) {
    this.#connection = connection;
    this.#link = link;
    this.uri = uri;
    this.languageId = languageId;
    this.fenceLabels = [languageId];
    this.#text = text;
    this.#sent = held?.text ?? text;
    this.#serves = [
      link.on(METHOD.diagnostics, (p) => {
        if (p.uri === uri) this.#received(shape.diagnostics(p.diagnostics), p.version ?? undefined);
      }),
    ];
    if (held) {
      this.#opened = true;
      this.#version = held.version;
      // Also the same text: what the server said of it, nobody here heard.
      this.send(true);
    } else this.#open();
  }

  /** Opens the document at the server with its text now, unless the link holds it back. */
  #open(): void {
    const text = this.#text;
    const { uri, languageId } = this;
    const params = { textDocument: { uri, languageId, version: this.#version, text } };
    this.#opened = this.#link.sync({ method: "textDocument/didOpen", params }, text);
    if (!this.#opened) return;
    this.#sent = text;
    this.#sentAt = Date.now();
    tell(this.#sentListeners, this.#version, text);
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

  get closed(): boolean {
    return this.#closed;
  }

  /** The server has the whole of `text` and nothing is waiting to be sent, nor held back. */
  get synced(): boolean {
    return this.#opened && this.#text === this.#sent;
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

  /**
   * The document is `text` now, its last `hidden` characters the hidden text after the reader's
   * code (D152); the server hears it soon, or at once with the next query.
   */
  update(text: string, hidden = 0): void {
    if (this.#closed) return;
    const before = this.#hidden;
    this.#hidden = Math.min(Math.max(0, hidden), text.length);
    // What the reader sees of the text moved (`shown` on or off): the diagnostics already in are
    // sorted again.
    if (text === this.#text && before !== this.#hidden && this.#raw)
      this.#received(this.#raw.items, this.#raw.version);
    if (text === this.#text) return;
    this.#text = text;
    if (this.#timer === undefined) this.#timer = setTimeout(() => this.flush(), FLUSH_MS);
  }

  /** What the editor shows of the document is `text` now: the hidden text after it stays (`update`). */
  show(text: string): void {
    const after = this.#text.slice(this.#text.length - this.#hidden);
    this.update(text + after, after.length);
  }

  /**
   * Sends what the server has not heard; what the link holds back stays unsent, for the next flush.
   * `again`: also a text it has heard, whole, for what the link tells with it changed (D179).
   */
  send(again = false): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#closed || (this.synced && !again)) return;
    if (!this.#opened) {
      this.#open();
      return;
    }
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
    const version = this.#version + 1;
    const params = { textDocument: { uri: this.uri, version }, contentChanges: content };
    const sent = this.#link.sync({ method: "textDocument/didChange", params }, after);
    if (!sent) return;
    this.#version = version;
    this.#sent = after;
    this.#sentAt = Date.now();
    tell(this.#sentListeners, this.#version, after);
  }

  /**
   * `send()` after a pause and before a query. A text too long for a message stays unsent, as one
   * the link holds back; the next run says so.
   */
  flush(): void {
    try {
      this.send();
    } catch (error) {
      if (!(error instanceof PlaygroundError && error.code === "protocol")) throw error;
    }
  }

  /** The last diagnostics as the server gave them, before the hidden text took its share. */
  #raw: { items: shape.DiagnosticAnswer[]; version: number | undefined } | undefined;

  #received(items: shape.DiagnosticAnswer[], version: number | undefined): void {
    if (this.#closed || (version !== undefined && version > this.#version)) return;
    this.#raw = { items, version };
    // One in the hidden text after the code is not the reader's; one that reaches it ends with the code.
    const end = this.#shownEnd();
    const shown = this.#shown(items, (d) => d.range.start).map((d) =>
      end === undefined || this.#shows(d.range.end, end)
        ? d
        : { ...d, range: { start: d.range.start, end } },
    );
    this.#diagnostics = { items: shown, version };
    tell(this.#diagnosticListeners, this.#diagnostics);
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

  /** The server's answer to one request, as it came. */
  async #answer<P>(
    row: PageRequest<P, Deferred, "none">,
    params: P,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const { timeoutMs } = this.#connection;
    const options = { timeoutMs, ...(signal ? { signal } : {}) };
    const read = (await this.#link.call(row, params, options)).validate(unknown());
    return read.ok ? read.value : undefined;
  }

  /**
   * Sends a request about this document, after the server has its text. `signal`: who asked wants the answer
   * no more, which tells the server (`$/cancelRequest`) and gives nothing.
   */
  async #ask<P extends { textDocument: { uri: string } }>(
    row: PageRequest<P, Deferred, "none">,
    params: Omit<P, "textDocument">,
    capable: boolean,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (this.#closed || this.#connection.closed || !capable || signal?.aborted) return undefined;
    this.flush();
    try {
      const asked = { textDocument: { uri: this.uri }, ...params } as P;
      const answer = await this.#answer(row, asked, signal);
      return signal?.aborted ? undefined : answer;
    } catch (error) {
      if (signal?.aborted) return undefined;
      // The document moved on, or the server gave up on it: nothing to say, not a failure.
      if (
        error instanceof RpcError &&
        (error.code === ErrorCodes.ContentModified || error.code === ErrorCodes.RequestCancelled)
      )
        return undefined;
      throw error;
    }
  }

  /**
   * Whether the answer a query got at `version` is for `document` as it stands, the asker's text now:
   * the whole, or what an editor shows of it.
   */
  isCurrent(version: number, document: string): boolean {
    return (
      !this.#closed &&
      version === this.#version &&
      this.synced &&
      (document === this.#text || document === this.#shownText())
    );
  }

  async hover(at: Position, { signal }: Asked = {}): Promise<shape.HoverAnswer | null> {
    return shape.hover(
      await this.#ask(METHOD.hover, { position: at }, this.capabilities.hover, signal),
    );
  }

  async completion(
    at: Position,
    context: Asked & { triggerCharacter?: string; explicit?: boolean } = {},
  ): Promise<shape.CompletionAnswer> {
    const [line, place] = [{ line: at.line, character: 0 }, at].map((p) => offsetAt(this.#text, p));
    const base = /^\s*/.exec(this.#text.slice(line, place))?.[0] ?? "";
    const raw = await this.#ask(
      METHOD.completion,
      {
        position: at,
        context:
          context.triggerCharacter !== undefined
            ? { triggerKind: 2, triggerCharacter: context.triggerCharacter }
            : { triggerKind: 1 },
      },
      this.capabilities.completion,
      context.signal,
    );
    const { items, incomplete } = shape.completion(raw, indented(base, this.indentUnit ?? "  "));
    return { items: items.map((item) => this.#editsShown(item)), incomplete };
  }

  /** `item` without its edits elsewhere if one reaches the hidden text after the code (D152). */
  #editsShown({ additionalTextEdits, ...item }: shape.CompletionItem): shape.CompletionItem {
    return additionalTextEdits && this.#showsAll(additionalTextEdits)
      ? { ...item, additionalTextEdits }
      : item;
  }

  /** Whether the server gives an item's documentation, or its edits elsewhere, only when asked for that item. */
  get resolvesCompletion(): boolean {
    return obj(this.#connection.server["completionProvider"])?.["resolveProvider"] === true;
  }

  /** `item` with what the server gives only when asked for it; as it is, if the server says nothing. */
  async resolveCompletion(item: shape.CompletionItem): Promise<shape.CompletionItem> {
    if (this.#closed || this.#connection.closed || !this.resolvesCompletion) return item;
    // The server's own item, sent back whole.
    const raw = await this.#answer(METHOD.completionResolve, item.raw as { label: string }).catch(
      () => undefined,
    );
    return this.#editsShown(shape.resolvedCompletion(item, raw));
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
    context: Asked & { triggerCharacter?: string; retrigger?: boolean } = {},
  ): Promise<shape.SignatureAnswer | null> {
    const raw = await this.#ask(
      METHOD.signatureHelp,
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
      context.signal,
    );
    return shape.signatureHelp(raw);
  }

  /** Places in this document past the text the editor shows are left out; another document's stay. */
  #ownShown(locations: shape.Location[]): shape.Location[] {
    const end = this.#shownEnd();
    return locations.filter((l) => l.uri !== this.uri || this.#shows(l.range.start, end));
  }

  async definition(at: Position, { signal }: Asked = {}): Promise<shape.Location[]> {
    return this.#ownShown(
      shape.locations(
        await this.#ask(METHOD.definition, { position: at }, this.capabilities.definition, signal),
      ),
    );
  }

  /**
   * Whether the server gives the text of the file at `uri`: one of its own, such as a library's, whose
   * scheme it names (`workspace.textDocumentContent`), never a document of the page.
   */
  givesFile(uri: string): boolean {
    const content = obj(obj(this.#connection.server["workspace"])?.["textDocumentContent"]);
    const schemes = content?.["schemes"];
    const scheme = uri.slice(0, uri.indexOf(":")).toLowerCase();
    return (
      Array.isArray(schemes) &&
      schemes.includes(scheme) &&
      is(METHOD.textDocumentContent.params, { uri })
    );
  }

  /** The text of the server's own file at `uri`; null if it gives none. */
  async fileText(uri: string): Promise<string | null> {
    if (this.#closed || this.#connection.closed || !this.givesFile(uri)) return null;
    return shape.fileText(await this.#answer(METHOD.textDocumentContent, { uri }));
  }

  async references(at: Position, includeDeclaration = true): Promise<shape.Location[]> {
    return this.#ownShown(
      shape.locations(
        await this.#ask(
          METHOD.references,
          { position: at, context: { includeDeclaration } },
          this.capabilities.references,
        ),
      ),
    );
  }

  async highlights(at: Position, { signal }: Asked = {}): Promise<shape.Highlight[]> {
    const { highlight } = this.capabilities;
    return this.#shown(
      shape.highlights(
        await this.#ask(METHOD.documentHighlight, { position: at }, highlight, signal),
      ),
      (h) => h.range.start,
    );
  }

  async foldingRanges({ signal }: Asked = {}): Promise<shape.FoldingRange[]> {
    const ranges = shape.foldingRanges(
      await this.#ask(METHOD.foldingRange, {}, this.capabilities.folding, signal),
    );
    const last = this.#shownEnd()?.line ?? Number.POSITIVE_INFINITY;
    return ranges.filter((f) => f.endLine <= last);
  }

  /** The hints over `range` (all the document by default), and the version they are for. */
  async inlayHints(
    range?: Range,
    { signal }: Asked = {},
  ): Promise<{ hints: shape.InlayHintAnswer[]; version: number }> {
    this.flush();
    const whole = {
      start: { line: 0, character: 0 },
      end: positionOf(this.#sent, this.#sent.length),
    };
    const raw = await this.#ask(
      METHOD.inlayHint,
      { range: range ?? whole },
      this.capabilities.inlayHints,
      signal,
    );
    return { hints: this.#shown(shape.inlayHints(raw), (h) => h.position), version: this.#version };
  }

  /**
   * The actions for `range`, each with its edit: one the server resolves is asked for it now, not when it is
   * chosen. The editor offers only the actions whose edit fits the reader's code (`editor/refactor.ts`), which it
   * cannot know without the edit, and an entry that does nothing would be worse than a list a moment later.
   */
  async codeActions(
    range: Range,
    options: { only?: readonly string[] } = {},
  ): Promise<shape.CodeAction[]> {
    const here = this.#diagnostics.items.filter((d) => overlaps(d.range, range));
    const raw = await this.#ask(
      METHOD.codeAction,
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
          // The server's own action, sent back whole.
          await this.#answer(METHOD.codeActionResolve, a.raw as { title: string }).catch(
            () => undefined,
          ),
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
    const unit = this.indentUnit ?? "  ";
    // A tab is as wide as CodeMirror and the static code draw it.
    const options =
      unit === "\t"
        ? { tabSize: 4, insertSpaces: false }
        : { tabSize: unit.length, insertSpaces: true };
    const raw = range
      ? await this.#ask(METHOD.rangeFormatting, { range, options }, caps.rangeFormat)
      : await this.#ask(METHOD.formatting, { options }, caps.format);
    if (raw === undefined || raw === null) return null;
    return { edits: shape.textEdits(raw), version };
  }

  /**
   * Whether the symbol at `at` may be renamed, and the range and name to start from: `{}` leaves
   * both to the host (a server with no prepare step), null when the server refuses.
   */
  async prepareRename(at: Position): Promise<shape.PrepareRename | null | undefined> {
    this.flush();
    if (!this.capabilities.rename) return null;
    if (obj(this.#connection.server["renameProvider"])?.["prepareProvider"] !== true) return {};
    const raw = await this.#ask(METHOD.prepareRename, { position: at }, true);
    return raw === undefined ? undefined : shape.prepareRename(raw);
  }

  /** The edit that renames the symbol at `at`; null when the server refuses or there is no symbol, undefined where no answer came. */
  async rename(
    at: Position,
    newName: string,
  ): Promise<{ edit: shape.WorkspaceEdit; version: number } | null | undefined> {
    this.flush();
    const version = this.#version;
    const prepared = await this.prepareRename(at);
    if (!prepared) return prepared;
    const raw = await this.#ask(METHOD.rename, { position: at, newName }, this.capabilities.rename);
    if (raw === undefined) return undefined;
    const edit = shape.workspaceEdit(raw);
    return edit ? { edit, version } : null;
  }

  /** The server's tokens for the whole document, with the version they are for. */
  async semanticTokens({
    signal,
  }: Asked = {}): Promise<{ tokens: shape.SemanticToken[]; version: number } | null> {
    this.flush();
    const version = this.#version;
    const provider = obj(this.#connection.server["semanticTokensProvider"]);
    const legend = obj(provider?.["legend"])?.["tokenTypes"];
    if (!Array.isArray(legend)) return null;
    const raw = await this.#ask(
      METHOD.semanticTokens,
      {},
      this.capabilities.semanticTokens,
      signal,
    );
    if (raw === undefined || raw === null) return null;
    return {
      tokens: this.#shown(shape.semanticTokens(raw, legend.map(String)), (t) => t),
      version,
    };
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
    for (const off of this.#serves) off();
  }

  /** Tells the server the document is closed. */
  close(): void {
    if (this.#closed) return;
    this.detach();
    this.#connection.forget(this);
    if (!this.#connection.closed)
      this.#link.sync({
        method: "textDocument/didClose",
        params: { textDocument: { uri: this.uri } },
      });
  }
}

function overlaps(a: Range, b: Range): boolean {
  const before = (p: Position, q: Position) =>
    p.line < q.line || (p.line === q.line && p.character <= q.character);
  return before(a.start, b.end) && before(b.start, a.end);
}
