/**
 * The `lsp` feature (docs/plan.md D85, D117): the language server's session on the engine's
 * connection, and the model's queries over it (`hover`, `complete`, `format`, `rename` and the
 * rest), with no editor and in the reader's code terms. It owns `diagnostics` and
 * `capabilities` of the snapshot. The editor's client (`editor-lsp.ts`) plugs into the session
 * it holds; below the `full` rung it keeps none (D114).
 *
 * Loads when the model wants the server (an editor attaches, `activate()` runs) or a query
 * method is called; a model made by `createModel()` names it in `use(lsp)`.
 */
import type { EditorView } from "@codemirror/view";
import type { RangeInput } from "../../data/snapshot.ts";
import type { Position, Range } from "../../protocol/index.ts";
import type { Connection } from "../../kernel/index.ts";
import { codeChanges } from "../queries/edits.ts";
import { render } from "../queries/markup.ts";
import {
  firstLineOf,
  resolveRange,
  toCodeRange as toCode,
  toDocumentRange,
} from "../code-range.ts";
import type { TextChange } from "../changes.ts";
import { LspConnection, type LspLink, type LspSession } from "../lsp-session.ts";
import { type Capabilities, NO_CAPABILITIES } from "../queries/capabilities.ts";
import type { EditorAdapter } from "../editor.ts";
import { builtin, reachesRemote } from "../model/internals.ts";
import type {
  CodeAction,
  CodeLocation,
  CompletionItem,
  Diagnostic,
  DocumentHighlight,
  FoldingRange,
  Hover,
  InlayHint,
  LspKeys,
  SignatureHelp,
} from "../model/types.ts";

/** What `loadFeature("lsp")` gives, and the facade's query methods call. */
export interface LspApi {
  hover(at: number | Position, options?: { part?: "setup" | "prelude" }): Promise<Hover | null>;
  inlayHints(range?: RangeInput): Promise<InlayHint[]>;
  diagnosticsSettled(): Promise<readonly Diagnostic[]>;
  complete(at: number | Position): Promise<CompletionItem[]>;
  signatureHelp(at: number | Position): Promise<SignatureHelp | null>;
  definition(at: number | Position): Promise<CodeLocation[]>;
  references(
    at: number | Position,
    options?: { includeDeclaration?: boolean },
  ): Promise<CodeLocation[]>;
  highlights(at: number | Position): Promise<DocumentHighlight[]>;
  foldingRanges(): Promise<FoldingRange[]>;
  codeActions(range: RangeInput, options?: { only?: readonly string[] }): Promise<CodeAction[]>;
  applyCodeAction(action: CodeAction): Promise<boolean>;
  format(options?: { range?: RangeInput }): Promise<boolean>;
  rename(at: number | Position, newName: string): Promise<number>;
  command(name: "rename" | "code-actions"): Promise<boolean>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    lsp: LspApi;
  }
}

export const lsp = /* @__PURE__ */ builtin<LspApi>("lsp", (host) => {
  const core = host.core;
  const model = host.model;
  let session: LspSession | undefined;
  let sessionFor: Promise<LspConnection> | undefined;
  /** The remote refused the server at a restart (D125): the session keeps its document and waits. */
  let waits = false;
  let offSession: (() => void) | undefined;
  let offDiagnostics: (() => void) | undefined;
  let closed = false;

  const slice = host.slice<LspKeys>({ diagnostics: [], capabilities: NO_CAPABILITIES }, () => ({
    capabilities: capabilities(),
  }));
  const diagnostics = (): readonly Diagnostic[] => slice.get().diagnostics;

  /** What the server answers now: every one false until it is ready (D85). */
  function capabilities(): Capabilities {
    if (core.state.server !== "ready") return NO_CAPABILITIES;
    return session ? session.capabilities : NO_CAPABILITIES;
  }

  function toDocRange(input: RangeInput): Range {
    return toDocumentRange(resolveRange(input, core.layout()), core.layout());
  }

  // ---- the session

  /** This playground's connection, as a session speaks through it. */
  function linkOf(l: Connection): LspLink {
    const why = core.why("auto");
    return {
      call: l.call,
      on: l.on,
      initialize: (params, timeoutMs) => l.initialize(params, why, { timeoutMs }),
      sync: (message) => core.sync(l, message),
    };
  }

  /** The language-server session's connection (D85): one per engine, shared by its playgrounds. */
  function lspConnection(l: Connection): Promise<LspConnection> {
    const link = linkOf(l);
    const locale = core.options.locale;
    const started = l.shared(
      "lsp-session",
      // `Connection.initialize` starts the server's worker with the session's own parameters (D113).
      () => LspConnection.start(link, locale ? { locale } : {}),
      (connection) => void connection.then((c) => c.close()).catch(() => {}),
    );
    // The server is initialized, for what asks next (the model's `initialize` for a run).
    const initialized = started.then(() => undefined);
    initialized.catch(() => {});
    l.shared("lsp-initialized", () => initialized);
    // A connection that failed to start is tried again by the next ask.
    started.catch(() => {
      l.unshare("lsp-session", started);
      l.unshare("lsp-initialized", initialized);
    });
    return started;
  }

  /**
   * Whether the engine runs without the server, which the remote refused at a restart (D125): a
   * connection made before has no worker then.
   */
  const without = (l: Connection): boolean => l.failure !== undefined && reachesRemote(l, "lsp");

  /** The session on the engine's connection: the document is opened there. */
  async function connectSession(l: Connection): Promise<void> {
    if (session && !waits) return;
    if (!sessionFor || waits) {
      core.serverState("starting");
      core.refresh();
      sessionFor ??= lspConnection(l);
    }
    const pending = sessionFor;
    try {
      const connection = await pending;
      // The worker starts now, and the engine gives it the `initialize` and the open documents it has.
      if (without(l)) await l.start("lsp", core.why("auto"), { roles: ["lsp"] });
      if (pending !== sessionFor || closed) return;
      // Two callers wait on the same connection: the first to resume opens the document.
      if (session) {
        waits = false;
        core.serverState("ready");
        core.refresh();
        return;
      }
      core.closeHeadless();
      const opened = connection.open(
        core.uri(),
        l.package.manifest.languageId ?? l.package.manifest.id,
        core.document().text,
        linkOf(l),
      );
      session = opened;
      opened.applier = (edits) => applyServerEdits(edits);
      opened.foreignMarkup = () => (core.connection() ?? l).foreign;
      offSession = opened.onDiagnostics(() => sessionDiagnostics());
      core.serverState("ready");
      void attachServer();
      sessionDiagnostics();
    } catch (error) {
      if (pending !== sessionFor) return;
      sessionFor = undefined;
      core.serverState("failed");
      core.fail(error);
    }
    core.refresh();
  }

  /** Connects when the engine is ready, the server is there and the model wants it (D113). */
  async function connect(l: Connection): Promise<void> {
    // The engine restarted without the server, or has it again.
    const left = session !== undefined && without(l);
    if (left !== waits) {
      waits = left;
      core.serverState(left ? "failed" : "ready");
      core.refresh();
    }
    if (core.hasServer(l) && core.asksServer()) await connectSession(l);
  }

  function closeSession(): void {
    offSession?.();
    offSession = undefined;
    session?.detach();
    session = undefined;
    sessionFor = undefined;
    waits = false;
  }

  /** The session's diagnostics are the model's when no editor shows them (an editor reports its own, placed over typing). */
  function sessionDiagnostics(): void {
    const current = session;
    if (!current || core.editor()) return;
    const { items, version } = current.diagnostics;
    if (version !== undefined && version < current.version) return;
    const layout = core.layout();
    reported(items.map((d) => ({ ...d, range: toCode(d.range, layout) })));
  }

  /** The diagnostics now: the snapshot has them, and the listeners hear. */
  function reported(next: Diagnostic[]): void {
    slice.set({ diagnostics: next });
    model.dispatchEvent(
      new CustomEvent("playground-diagnostics", { detail: { diagnostics: [...next] } }),
    );
    core.touched();
  }

  /** A server's `workspace/applyEdit` for this document: the reader's edit, if it lies in the code. */
  function applyServerEdits(edits: readonly { range: Range; newText: string }[]): boolean {
    const current = session;
    const doc = core.document();
    if (!current || current.text !== doc.text) return false;
    const changes = codeChanges(doc.text, doc.codeStart, edits);
    if (!changes) return false;
    model.applyChanges(changes, { as: "reader" });
    return true;
  }

  /** Plugs the editor into the session: the `full` rung's chunk, loaded now. */
  async function attachServer(): Promise<void> {
    const editor = core.editor();
    const current = session;
    if (!editor || !current || core.rung() !== "full") return;
    const { capableDeps, sessionExtensions } = await import("../editor-lsp.ts");
    // Highlights and folding are code only a server that offers them downloads (D130).
    const caps = current.capabilities;
    const some = caps.highlight || caps.folding ? await import("../editor/capable.ts") : undefined;
    if (core.editor() !== editor || session !== current || core.rung() !== "full") return;
    editor.setServer((start, disable) => [
      sessionExtensions(current, start, disable),
      some?.capable(caps, disable, capableDeps) ?? [],
    ]);
  }

  /** Below the `full` rung nothing keeps a session, and the diagnostics it gave are gone. */
  function dropServer(): void {
    // The server is told the document is closed; the next run opens it as the page's own.
    session?.close();
    closeSession();
    core.serverState("off");
    if (diagnostics().length > 0) reported([]);
  }

  core.engine({
    connect,
    dropped() {
      closeSession();
      core.editor()?.setServer(null);
    },
    editor(editor) {
      offDiagnostics?.();
      offDiagnostics = undefined;
      if (!editor) {
        sessionDiagnostics();
        return;
      }
      offDiagnostics = editor.onDiagnostics((found) => {
        const layout = core.layout();
        reported(found.map((d) => ({ ...d, range: toCode(d.range, layout) })));
      });
      if (session) void attachServer();
    },
    rung(rung) {
      if (rung === "full") {
        if (session) void attachServer();
      } else {
        core.editor()?.setServer(null);
        dropServer();
      }
    },
    sync(text) {
      if (!session) return false;
      session.update(text);
      session.flush();
      return true;
    },
    open: () => session !== undefined,
    settled: () => sessionFor?.catch(() => {}),
  });
  host.onDispose(() => {
    closed = true;
    offDiagnostics?.();
    session?.close();
    closeSession();
  });

  // ---- the queries

  async function hover(
    at: number | Position,
    options: { part?: "setup" | "prelude" } = {},
  ): Promise<Hover | null> {
    if (session) {
      const position = atPosition(at, options.part);
      const layout = core.layout();
      const answer = await ask(null, (s) => s.hover(position));
      if (!answer) return null;
      const { text, html } = await render(answer.contents, core.connection()?.foreign ?? false);
      if (text === "") return null;
      return { text, html, ...(answer.range ? { range: toCode(answer.range, layout) } : {}) };
    }
    return null;
  }

  async function inlayHints(range?: RangeInput): Promise<InlayHint[]> {
    if (session) {
      const doc = range ? toDocRange(range) : undefined;
      const first = firstLineOf(core.layout());
      const answer = await ask(undefined, (s) => s.inlayHints(doc));
      return (answer?.hints ?? [])
        .filter((h) => h.position.line >= first)
        .map((h) => ({
          ...h,
          position: { line: h.position.line - first, character: h.position.character },
        }));
    }
    return [];
  }

  /** The session, with the server's answer to a query ready for it: none unless the model uses one and the server is up. */
  function ask<T>(fallback: T, query: (session: LspSession) => Promise<T>): Promise<T> {
    const current = session;
    if (!current || core.state.server !== "ready" || current.closed)
      return Promise.resolve(fallback);
    current.update(core.document().text);
    return query(current).catch(() => fallback);
  }

  /** A place in the code (offset or position) as a position in the document. */
  function atPosition(at: number | Position, part?: "setup" | "prelude"): Position {
    const layout = core.layout();
    const range = resolveRange(
      typeof at === "number"
        ? { from: at, to: at, ...(part ? { part } : {}) }
        : { start: at, end: at, ...(part ? { part } : {}) },
      layout,
    );
    return toDocumentRange(range, layout).start;
  }

  async function diagnosticsSettled(): Promise<readonly Diagnostic[]> {
    const current = session;
    if (!current || core.state.server !== "ready") return diagnostics();
    current.update(core.document().text);
    await current.diagnosticsSettled().catch(() => undefined);
    // An editor places the diagnostics itself; give it the turn it needs.
    await Promise.resolve();
    if (!core.editor()) sessionDiagnostics();
    return diagnostics();
  }

  async function complete(at: number | Position): Promise<CompletionItem[]> {
    const position = atPosition(at);
    const layout = core.layout();
    const answer = await ask(undefined, (s) => s.completion(position));
    return (answer?.items ?? []).map((i) => ({
      label: i.label,
      ...(i.kind === undefined ? {} : { kind: i.kind }),
      ...(i.detail ? { detail: i.detail } : {}),
      ...(i.documentation ? { documentation: i.documentation.value } : {}),
      insertText: i.insertText,
      ...(i.filterText ? { filterText: i.filterText } : {}),
      ...(i.sortText ? { sortText: i.sortText } : {}),
      ...(i.range ? { range: toCode(i.range, layout) } : {}),
    }));
  }

  async function signatureHelp(at: number | Position): Promise<SignatureHelp | null> {
    const position = atPosition(at);
    const answer = await ask(null, (s) => s.signatureHelp(position));
    if (!answer) return null;
    return {
      signatures: answer.signatures.map((sig) => ({
        label: sig.label,
        ...(sig.documentation ? { documentation: sig.documentation.value } : {}),
        parameters: sig.parameters.map((p) => ({
          label: Array.isArray(p.label) ? sig.label.slice(p.label[0], p.label[1]) : p.label,
          ...(p.documentation ? { documentation: p.documentation.value } : {}),
        })),
        ...(sig.activeParameter === undefined ? {} : { activeParameter: sig.activeParameter }),
      })),
      activeSignature: answer.activeSignature,
      activeParameter: answer.activeParameter,
    };
  }

  function locations(found: readonly { uri: string; range: Range }[]): CodeLocation[] {
    const layout = core.layout();
    const own = core.uri();
    return found.map((l) =>
      l.uri === own
        ? { own: true, uri: l.uri, range: toCode(l.range, layout) }
        : { own: false, uri: l.uri, range: l.range },
    );
  }

  async function definition(at: number | Position): Promise<CodeLocation[]> {
    const position = atPosition(at);
    return locations(await ask([], (s) => s.definition(position)));
  }

  async function references(
    at: number | Position,
    options: { includeDeclaration?: boolean } = {},
  ): Promise<CodeLocation[]> {
    const position = atPosition(at);
    return locations(
      await ask([], (s) => s.references(position, options.includeDeclaration ?? true)),
    );
  }

  async function highlights(at: number | Position): Promise<DocumentHighlight[]> {
    const position = atPosition(at);
    const layout = core.layout();
    const found = await ask([], (s) => s.highlights(position));
    return found.map((h) => ({ range: toCode(h.range, layout), kind: h.kind }));
  }

  async function foldingRanges(): Promise<FoldingRange[]> {
    const first = firstLineOf(core.layout());
    const found = await ask([], (s) => s.foldingRanges());
    return found
      .filter((f) => f.startLine >= first)
      .map((f) => ({ ...f, startLine: f.startLine - first, endLine: f.endLine - first }));
  }

  /** Server edits as changes in the reader's code, for the document as it stands; null if they reach hidden code. */
  function changesOf(
    session: LspSession,
    edits: readonly { range: Range; newText: string }[],
  ): TextChange[] | null {
    const doc = core.document();
    if (session.text !== doc.text) return null;
    return codeChanges(doc.text, doc.codeStart, edits);
  }

  async function codeActions(
    range: RangeInput,
    options: { only?: readonly string[] } = {},
  ): Promise<CodeAction[]> {
    const layout = core.layout();
    const resolved = toDocumentRange(resolveRange(range, layout), layout);
    const code = model.code;
    return ask([], async (session) => {
      const actions = await session.codeActions(resolved, options);
      if (!session.isCurrent(session.version)) return [];
      return actions.flatMap((a) => {
        const edits = a.edit ? session.editsFor(a.edit) : null;
        const changes = edits ? changesOf(session, edits) : null;
        // One that only runs a command, or edits elsewhere or in hidden code, is not offered.
        return changes
          ? [
              {
                title: a.title,
                ...(a.kind ? { kind: a.kind } : {}),
                ...(a.isPreferred ? { isPreferred: true } : {}),
                changes,
                code,
              },
            ]
          : [];
      });
    });
  }

  async function applyCodeAction(action: CodeAction): Promise<boolean> {
    if (action.code !== model.code || model.readOnly) return false;
    try {
      model.applyChanges(action.changes, { as: "reader" });
    } catch {
      return false;
    }
    return true;
  }

  async function format(options: { range?: RangeInput } = {}): Promise<boolean> {
    if (model.readOnly) return false;
    const layout = core.layout();
    const range = options.range
      ? toDocumentRange(resolveRange(options.range, layout), layout)
      : undefined;
    return ask(false, async (session) => {
      const answer = await session.format(range);
      if (!answer || !session.isCurrent(answer.version)) return false;
      const changes = changesOf(session, answer.edits);
      if (!changes) return false;
      if (changes.length > 0) model.applyChanges(changes, { as: "reader" });
      return true;
    });
  }

  async function rename(at: number | Position, newName: string): Promise<number> {
    if (model.readOnly) return 0;
    const position = atPosition(at);
    return ask(0, async (session) => {
      const answer = await session.rename(position, newName);
      if (!answer || !session.isCurrent(answer.version)) return 0;
      const edits = session.editsFor(answer.edit);
      const changes = edits ? changesOf(session, edits) : null;
      if (!changes) return 0;
      if (changes.length > 0) model.applyChanges(changes, { as: "reader" });
      return changes.length;
    });
  }

  /** The editor's own box for a request that asks the reader something (the toolbar's Rename and Actions). */
  async function command(name: "rename" | "code-actions"): Promise<boolean> {
    const editor = core.editor() as (EditorAdapter & { view?: EditorView }) | undefined;
    const caps = capabilities();
    const offered = name === "rename" ? caps.rename : caps.codeActions;
    if (!editor?.view || !session || !offered || model.readOnly || core.rung() !== "full")
      return false;
    const { runCommand } = await import("../editor-lsp.ts");
    return runCommand(editor.view, name);
  }

  return {
    hover,
    inlayHints,
    diagnosticsSettled,
    complete,
    signatureHelp,
    definition,
    references,
    highlights,
    foldingRanges,
    codeActions,
    applyCodeAction,
    format,
    rename,
    command,
  };
});
