/**
 * The `lsp` feature (docs/plan.md D85, D117): the language server's session on the engine's
 * connection, and the model's queries over it (`hover`, `complete`, `format`, `rename` and the
 * rest), with no editor and in the reader's code terms. It owns `diagnostics` and
 * `capabilities` of the snapshot. It reaches the engine through the core's port, which hands it
 * no connection, and the editor through its part (`lsp.editor.ts`, D138), which every editor on
 * the `full` rung takes; below that rung it keeps no session (D114).
 *
 * Loads when the model wants the server (`activate()` runs, the reader turns to the editor (D178),
 * or, where one worker runs the code too, an editor attaches) or a query method is called; a model
 * made by `createModel()` names it in `use(lsp)`.
 */
import type { RangeInput } from "../../data/snapshot.ts";
import type { Position, Range } from "../../protocol/index.ts";
import { type Around, codeChanges } from "../queries/edits.ts";
import { render } from "../queries/markup.ts";
import {
  firstLineOf,
  layoutOf,
  resolveRange,
  toCodeRange as toCode,
  toDocumentRange,
} from "../code-range.ts";
import type { TextChange } from "../changes.ts";
import { LspConnection, type LspSession } from "../lsp-session.ts";
import { type Capabilities, NO_CAPABILITIES } from "../queries/capabilities.ts";
import { type CorePort, coreFeature, type ServerEngine } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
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
import type { ServerCommand, ServerEditor, ServerSide } from "./lsp.editor.ts";

/** What `feature("lsp")` gives. */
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

/** The feature's part of the editor: a chunk of its own, loaded with an editor on the `full` rung. */
const PART = { load: () => import("./lsp.editor.ts").then((m) => m.serverPart) };

/** The engine stopped. Made here, since the engine keeps it: it holds nothing of the playground that started the server. */
const engineStopped = (made: Promise<LspConnection>) =>
  void made.then((c) => c.close()).catch(() => {});

export const lsp = /* @__PURE__ */ coreFeature({
  name: "lsp",
  install: (host: FeatureHost, core: CorePort): LspApi => {
    const model = host.model;
    let session: LspSession | undefined;
    let sessionFor: Promise<LspConnection> | undefined;
    /** Takes this playground out of the connection it spoke to the server through; none before it did. */
    let leave: (() => void) | undefined;
    /** The remote refused the server at a restart (D125): the session keeps its document and waits. */
    let waits = false;
    let offSession: (() => void) | undefined;
    /** The session's part of the editor (`lsp.editor.ts`), registered while a session is open. */
    let offPart: (() => void) | undefined;
    /** The editors that show the session now: none, and no editor shows its diagnostics. */
    const shown = new Set<ServerEditor>();
    /**
     * The session's part on its way into an editor, settled once the editor has it or its load
     * failed: a command pressed meanwhile waits for its runner. None while no editor asked for it.
     */
    let arriving: Promise<void> | undefined;
    let closed = false;

    const slice = host.slice<LspKeys>({ diagnostics: [], capabilities: NO_CAPABILITIES }, () => ({
      capabilities: capabilities(),
    }));
    const diagnostics = (): readonly Diagnostic[] => slice.get().diagnostics;
    const layoutNow = () => layoutOf(host);

    /** What the server answers now: every one false until it is ready (D85). */
    function capabilities(): Capabilities {
      if (model.state.server !== "ready") return NO_CAPABILITIES;
      return session ? session.capabilities : NO_CAPABILITIES;
    }

    function toDocRange(input: RangeInput): Range {
      const at = layoutNow();
      return toDocumentRange(resolveRange(input, at), at);
    }

    // ---- the session

    /** The session on the engine: the document is opened there. */
    async function connectSession(engine: ServerEngine): Promise<void> {
      if (session && !waits) return;
      if (!sessionFor || waits) {
        link.state("starting");
        const locale = host.options().locale;
        // `initialize` starts the server's worker with the session's own parameters (D113).
        sessionFor ??= engine.shared(
          () => LspConnection.start(engine.link, locale ? { locale } : {}),
          engineStopped,
        );
      }
      const pending = sessionFor;
      leave = () =>
        void pending.then(
          (c) => c.leave(engine.link),
          () => {},
        );
      try {
        const connection = await pending;
        // The worker starts now, and the engine gives it the `initialize` and the open documents it has.
        if (engine.without()) await engine.start();
        if (pending !== sessionFor || closed) return;
        // Two callers wait on the same connection: the first to resume opens the document.
        if (session) {
          waits = false;
          link.state("ready");
          return;
        }
        const opened = connection.open(
          engine.uri,
          engine.languageId,
          host.document.composed().text,
          engine.link,
          link.takeHeadless(),
        );
        session = opened;
        opened.applier = (edits) => applyServerEdits(opened, edits);
        opened.foreignMarkup = () => link.foreign();
        const manifest = host.package()?.manifest;
        opened.indentUnit = manifest?.editor?.indentUnit;
        if (manifest)
          opened.fenceLabels = [engine.languageId, manifest.id, ...(manifest.aliases ?? [])];
        give(opened);
        offSession = opened.onDiagnostics(() => sessionDiagnostics());
        link.state("ready");
        showSession(opened);
        sessionDiagnostics();
      } catch (error) {
        if (pending !== sessionFor) return;
        sessionFor = undefined;
        link.state("failed", error);
      }
    }

    /** Connects when the engine is ready, the server is there and the model wants it (D113). */
    async function connect(engine: ServerEngine): Promise<void> {
      // The engine restarted without the server, or has it again.
      const left = session !== undefined && engine.without();
      if (left !== waits) {
        waits = left;
        link.state(left ? "failed" : "ready");
      }
      if (link.wanted()) await connectSession(engine);
    }

    function closeSession(): void {
      offSession?.();
      offSession = undefined;
      const ended = session;
      session = undefined;
      sessionFor = undefined;
      waits = false;
      ended?.detach();
      // The editors let go of the session's part.
      offPart?.();
      offPart = undefined;
      arriving = undefined;
    }

    /** This playground is gone, or leaves the engine: the server's connection lives on without it. */
    function leaveServer(): void {
      closeSession();
      leave?.();
      leave = undefined;
    }

    /** Every editor on the `full` rung draws the session through the feature's part, from now and after each remake. */
    function showSession(opened: LspSession): void {
      offPart?.();
      const side: ServerSide = {
        diagnostics: (found) => {
          const at = layoutNow();
          reported(found.map((d) => ({ ...d, range: toCode(d.range, at) })));
        },
        mounted: (editor) => {
          shown.add(editor);
          return () => {
            shown.delete(editor);
            sessionDiagnostics();
          };
        },
      };
      offPart = host.editor.part({
        codemirror: {
          load: () => {
            const made = PART.load().then((make) => make(opened, side));
            // The core gives the editor the part right after it is made, before the next task.
            const next = () => new Promise<void>((resolve) => setTimeout(resolve));
            arriving = made.then(next, next);
            return made;
          },
        },
      });
    }

    /** The session's diagnostics are the model's when no editor shows them (an editor reports its own, placed over typing). */
    function sessionDiagnostics(): void {
      const current = session;
      if (!current || shown.size > 0) return;
      const { items, version } = current.diagnostics;
      if (version !== undefined && version < current.version) return;
      const at = layoutNow();
      reported(
        items.map(({ relatedInformation: _, ...d }) => ({ ...d, range: toCode(d.range, at) })),
      );
    }

    /** The diagnostics now: the snapshot has them, and the listeners hear. */
    function reported(next: Diagnostic[]): void {
      slice.set({ diagnostics: next });
      host.emit("playground-diagnostics", { diagnostics: [...next] });
    }

    /**
     * Gives the session `text` (the composed document unless said), with the length of the hidden
     * text after the reader's code at its end: the server's to read, not the editor's (D152).
     */
    function give(current: LspSession, text = host.document.composed().text): void {
      const doc = host.document.composed();
      const suffix = doc.text.slice(doc.codeEnd);
      // A text after the code that the page shows is the reader's to see: its errors are theirs
      // (D197).
      const hidden = host.options().shown?.includes("after") ? "" : suffix;
      current.update(text, hidden && text.endsWith(hidden) ? hidden.length : 0);
    }

    /**
     * Server edits of the text `session` heard at `version` as changes in the reader's code; null if
     * the document is another one now, or they are refused (`codeChanges`).
     */
    function changesOf(
      session: LspSession,
      version: number,
      edits: readonly { range: Range; newText: string }[],
      around: Around = "kept",
    ): TextChange[] | null {
      const doc = host.document.composed();
      return session.isCurrent(version, doc.text)
        ? codeChanges(doc.text, { from: doc.codeStart, to: doc.codeEnd }, edits, around)
        : null;
    }

    /**
     * What applies a server's `workspace/applyEdit` to this document as the reader's edit; none if it is
     * refused. A server sends one when it likes, so read-only code refuses it here.
     */
    function applyServerEdits(
      session: LspSession,
      edits: readonly { range: Range; newText: string }[],
    ): (() => void) | undefined {
      if (model.readOnly) return undefined;
      const changes = changesOf(session, session.version, edits);
      return changes ? () => model.applyChanges(changes, { provenance: "reader" }) : undefined;
    }

    const link = core.server({
      connect,
      dropped: leaveServer,
      // Below the `full` rung nothing keeps a session, and the diagnostics it gave are gone.
      lowered: () => {
        // The server is told the document is closed; the next run opens it as the page's own.
        session?.close();
        closeSession();
        link.state("off");
        if (diagnostics().length > 0) reported([]);
      },
      sync: (text, again) => {
        if (!session) return false;
        give(session, text);
        session.send(again);
        return true;
      },
      open: () => session !== undefined,
      settled: () => sessionFor?.catch(() => {}),
    });
    host.onDispose(() => {
      closed = true;
      session?.close();
      leaveServer();
    });

    // ---- the queries

    async function hover(
      at: number | Position,
      options: { part?: "setup" | "prelude" } = {},
    ): Promise<Hover | null> {
      if (session) {
        const position = atPosition(at, options.part);
        const layout = layoutNow();
        const answer = await ask(null, (s) => s.hover(position));
        if (!answer) return null;
        const { text, html } = await render(answer.contents, link.foreign());
        if (text === "") return null;
        return { text, html, ...(answer.range ? { range: toCode(answer.range, layout) } : {}) };
      }
      return null;
    }

    async function inlayHints(range?: RangeInput): Promise<InlayHint[]> {
      if (session) {
        const doc = range ? toDocRange(range) : undefined;
        const first = firstLineOf(layoutNow());
        const answer = await ask(undefined, (s) => s.inlayHints(doc));
        return (answer?.hints ?? [])
          .filter((h) => h.position.line >= first)
          .map(({ parts: _parts, tooltip: _tooltip, ...h }) => ({
            ...h,
            position: { line: h.position.line - first, character: h.position.character },
          }));
      }
      return [];
    }

    /** The session, with the server's answer to a query ready for it: none unless the model uses one and the server is up. */
    function ask<T>(fallback: T, query: (session: LspSession) => Promise<T>): Promise<T> {
      const current = session;
      if (!current || model.state.server !== "ready" || current.closed)
        return Promise.resolve(fallback);
      give(current);
      return query(current).catch(() => fallback);
    }

    /** A place in the code (offset or position) as a position in the document. */
    function atPosition(at: number | Position, part?: "setup" | "prelude"): Position {
      const layout = layoutNow();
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
      if (!current || model.state.server !== "ready") return diagnostics();
      give(current);
      await current.diagnosticsSettled().catch(() => undefined);
      // An editor places the diagnostics itself; give it the turn it needs.
      await Promise.resolve();
      sessionDiagnostics();
      return diagnostics();
    }

    async function complete(at: number | Position): Promise<CompletionItem[]> {
      const position = atPosition(at);
      const layout = layoutNow();
      const { text, codeStart: from, codeEnd: to } = host.document.composed();
      const answer = await ask(undefined, (s) => s.completion(position));
      return (answer?.items ?? []).map((i) => {
        // An edit of hidden code is not offered, as nowhere.
        const changes =
          i.additionalTextEdits && codeChanges(text, { from, to }, i.additionalTextEdits, "kept");
        return {
          label: i.label,
          ...(i.kind === undefined ? {} : { kind: i.kind }),
          ...(i.detail ? { detail: i.detail } : {}),
          ...(i.documentation ? { documentation: i.documentation.value } : {}),
          insertText: i.insertText,
          ...(i.places ? { places: i.places } : {}),
          ...(i.filterText ? { filterText: i.filterText } : {}),
          ...(i.sortText ? { sortText: i.sortText } : {}),
          ...(i.range ? { range: toCode(i.range, layout) } : {}),
          ...(changes ? { changes } : {}),
        };
      });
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
      const layout = layoutNow();
      const own = session?.uri;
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
      const layout = layoutNow();
      const found = await ask([], (s) => s.highlights(position));
      return found.map((h) => ({ range: toCode(h.range, layout), kind: h.kind }));
    }

    async function foldingRanges(): Promise<FoldingRange[]> {
      const first = firstLineOf(layoutNow());
      const found = await ask([], (s) => s.foldingRanges());
      return found
        .filter((f) => f.startLine >= first)
        .map((f) => ({ ...f, startLine: f.startLine - first, endLine: f.endLine - first }));
    }

    async function codeActions(
      range: RangeInput,
      options: { only?: readonly string[] } = {},
    ): Promise<CodeAction[]> {
      const layout = layoutNow();
      const resolved = toDocumentRange(resolveRange(range, layout), layout);
      const code = model.code;
      return ask([], async (session) => {
        session.flush();
        const { version } = session;
        const actions = await session.codeActions(resolved, options);
        return actions.flatMap((a) => {
          const edits = a.edit ? session.editsFor(a.edit) : null;
          const changes = edits ? changesOf(session, version, edits) : null;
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
        model.applyChanges(action.changes, { provenance: "reader" });
      } catch {
        return false;
      }
      return true;
    }

    async function format(options: { range?: RangeInput } = {}): Promise<boolean> {
      if (model.readOnly) return false;
      const layout = layoutNow();
      const range = options.range
        ? toDocumentRange(resolveRange(options.range, layout), layout)
        : undefined;
      return ask(false, async (session) => {
        const answer = await session.format(range);
        const doc = host.document.composed().text;
        if (!answer || !session.isCurrent(answer.version, doc)) return false;
        const changes = changesOf(session, answer.version, answer.edits, "respaced");
        if (!changes) for (const editor of shown) editor.refused();
        if (!changes) return false;
        if (changes.length > 0) model.applyChanges(changes, { provenance: "reader" });
        return true;
      });
    }

    async function rename(at: number | Position, newName: string): Promise<number> {
      if (model.readOnly) return 0;
      const position = atPosition(at);
      return ask(0, async (session) => {
        const answer = await session.rename(position, newName);
        const edits = answer && session.editsFor(answer.edit);
        const changes = edits && changesOf(session, answer.version, edits);
        if (!changes) return 0;
        if (changes.length > 0) model.applyChanges(changes, { provenance: "reader" });
        return changes.length;
      });
    }

    /** The editor's own box for a request that asks the reader something (the toolbar's Rename and Actions). */
    async function command(name: ServerCommand): Promise<boolean> {
      // The server is ready before the editor has the session's part.
      if (shown.size === 0) await arriving;
      const caps = capabilities();
      const offered = name === "rename" ? caps.rename : caps.codeActions;
      // An editor on the `full` rung that shows the session runs it.
      const [editor] = shown;
      if (!editor || !session || !offered || model.readOnly) return false;
      return editor.run(name);
    }

    /** A query brings a server that waits for the reader's turn to the editor, and waits for it (D178). */
    const asks =
      <A extends unknown[], R>(query: (...given: A) => Promise<R>) =>
      async (...given: A): Promise<R> => {
        if (model.state.server !== "ready") await link.asked();
        return query(...given);
      };

    return {
      hover: asks(hover),
      inlayHints: asks(inlayHints),
      diagnosticsSettled: asks(diagnosticsSettled),
      complete: asks(complete),
      signatureHelp: asks(signatureHelp),
      definition: asks(definition),
      references: asks(references),
      highlights: asks(highlights),
      foldingRanges: asks(foldingRanges),
      codeActions: asks(codeActions),
      applyCodeAction,
      format: asks(format),
      rename: asks(rename),
      command: asks(command),
    };
  },
});
