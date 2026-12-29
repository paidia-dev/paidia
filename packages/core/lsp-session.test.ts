import { afterEach, describe, expect, it } from "vitest";
import {
  hostNegotiation,
  PAGE_KINDS,
  PlaygroundError,
  PROTOCOL_VERSION,
} from "../protocol/index.ts";
import { type Channel, linkOver, pair } from "../kernel/node.ts";
import { fake, type Handler, echoServer, sessionOver } from "./lsp-fake.ts";
import { LspConnection, type LspSession } from "./lsp-session.ts";

const cleanups: (() => Promise<void> | void)[] = [];

/** The echo package's worker, running under Node: the session's server. */
async function echoConnection() {
  const server = await echoServer();
  cleanups.push(() => server.terminate());
  const link = linkOver(server.channel);
  return { connection: await LspConnection.start(link), link };
}
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

const settle = () => new Promise((r) => setTimeout(r, 5));
const URI = "playground:///t/main.echo";

describe("the session against the echo package", () => {
  it("opens a document and answers each query the package offers", async () => {
    const { connection, link } = await echoConnection();
    expect(connection.capabilities).toMatchObject({
      hover: true,
      completion: true,
      signatureHelp: true,
      definition: true,
      inlayHints: true,
      semanticTokens: true,
      format: false,
      rename: false,
    });
    const session = connection.open(URI, "echo", "Echo keys\n!wrong", link);
    expect((await session.hover({ line: 0, character: 1 }))?.contents[0]?.value).toBe(
      "echo: 16 characters",
    );
    expect((await session.completion({ line: 0, character: 0 })).items.map((i) => i.label)).toEqual(
      ["echo", "shout", "echo-back"],
    );
    expect((await session.signatureHelp({ line: 0, character: 0 }))?.signatures[0]?.label).toBe(
      "echo(text)",
    );
    expect(await session.definition({ line: 0, character: 3 })).toEqual([
      { uri: URI, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } },
    ]);
    const hints = await session.inlayHints();
    expect(hints.hints).toEqual([
      { position: { line: 0, character: 9 }, label: ": 9", paddingLeft: true },
    ]);
    const tokens = await session.semanticTokens();
    expect(tokens?.tokens.map((t) => [t.line, t.character, t.length, t.type])).toEqual([
      [0, 0, 4, "type"],
    ]);
    // What the package does not offer is not asked.
    expect(await session.foldingRanges()).toEqual([]);
    expect(await session.format()).toBeNull();
    session.close();
  });

  it("tells the package each change, and settles diagnostics a second after it for a server with no version", async () => {
    const { connection, link } = await echoConnection();
    const session = connection.open(URI, "echo", "fine", link);
    const started = Date.now();
    expect((await session.diagnosticsSettled()).items).toEqual([]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    session.update("fine\n!wrong");
    const settled = await session.diagnosticsSettled();
    expect(settled.items.map((d) => d.message)).toEqual(["a bang"]);
    expect(settled.items[0]?.range.start.line).toBe(1);
    expect(session.version).toBe(2);
    expect(session.synced).toBe(true);
  }, 10_000);
});

describe("the session's initialize (D84)", () => {
  /** The params of the `initialize` request that `options` makes the connection send. */
  async function initializeWith(options: { locale?: string }): Promise<Record<string, unknown>> {
    const server = fake({});
    const sent: string[] = [];
    const channel: Channel = {
      send: (text) => {
        sent.push(text);
        server.channel.send(text);
      },
      subscribe: (h) => server.channel.subscribe(h),
      unsubscribe: (h) => server.channel.unsubscribe(h),
    };
    (await LspConnection.start(linkOver(channel), options)).close();
    const init = sent
      .map((t) => JSON.parse(t) as { method?: string; params: Record<string, unknown> })
      .find((m) => m.method === "initialize");
    if (!init) throw new Error("no initialize sent");
    return init.params;
  }

  it("lists no host feature, which the kernel names, and gives the page's locale", async () => {
    const params = await initializeWith({ locale: "pt-BR" });
    expect(params["locale"]).toBe("pt-BR");
    expect(
      (params["capabilities"] as { experimental: { playground: unknown } }).experimental.playground,
    ).toEqual({ version: PROTOCOL_VERSION, kinds: PAGE_KINDS });
    expect(hostNegotiation(params)).toEqual({ features: [], locale: "pt-BR" });
  });

  it("sends no locale without one, or for one that is not a language tag", async () => {
    expect(await initializeWith({})).not.toHaveProperty("locale");
    expect(await initializeWith({ locale: "not a tag!" })).not.toHaveProperty("locale");
  });
});

describe("the session's document", () => {
  it("opens with version 1, batches changes, and sends full or ranged ones as the server asks", async () => {
    for (const [kind, expected] of [
      [1, [{ text: "abXd" }]],
      [
        2,
        [
          {
            range: { start: { line: 0, character: 2 }, end: { line: 0, character: 3 } },
            text: "X",
          },
        ],
      ],
    ] as const) {
      const server = fake({ textDocumentSync: kind });
      const session = await sessionOver(server.channel, URI, "toy", "abcd");
      session.update("abxd");
      session.update("abXd");
      session.flush();
      session.flush();
      await settle();
      expect(server.seen.map((s) => s.method)).toEqual([
        "initialized",
        "textDocument/didOpen",
        "textDocument/didChange",
      ]);
      expect(server.seen[1]?.params["textDocument"]).toMatchObject({ version: 1, text: "abcd" });
      expect(server.seen[2]?.params).toMatchObject({
        textDocument: { uri: URI, version: 2 },
        contentChanges: expected,
      });
      // The same text again, whole, where what goes with it changed (D179).
      session.send(true);
      await settle();
      expect(server.seen.at(-1)?.params).toMatchObject({
        textDocument: { uri: URI, version: 3 },
        contentChanges: [{ text: "abXd" }],
      });
      session.close();
      await settle();
      expect(server.seen.at(-1)?.method).toBe("textDocument/didClose");
    }
  });

  it("flushes a pending change by itself soon, and before a query", async () => {
    const server = fake(
      { textDocumentSync: 1, hoverProvider: true },
      { "textDocument/hover": () => null },
    );
    const over = linkOver(server.channel);
    const link = { ...over };
    const session = (await LspConnection.start(link)).open(URI, "toy", "a", link);
    session.update("ab");
    await session.hover({ line: 0, character: 0 });
    expect(server.seen.at(-1)?.method).toBe("textDocument/didChange");
    session.update("abc");
    await new Promise((r) => setTimeout(r, 200));
    const changes = () => server.seen.filter((s) => s.method === "textDocument/didChange").length;
    expect(changes()).toBe(2);
    // A text that cannot be sent waits: neither throws, but a run's `send()` does.
    link.sync = () => {
      throw new PlaygroundError("code-too-long", "too long");
    };
    session.update("abcd");
    await new Promise((r) => setTimeout(r, 200));
    expect(await session.hover({ line: 0, character: 0 })).toBeNull();
    expect(() => session.send()).toThrow("too long");
    link.sync = over.sync;
    session.flush();
    await settle();
    expect([changes(), session.synced]).toEqual([3, true]);
  });

  it("settles at once for the version a server publishes, and ignores a version it has not been sent", async () => {
    const server = fake({ textDocumentSync: 1 });
    const session = await sessionOver(server.channel, URI, "toy", "a");
    session.update("b");
    let settled = false;
    const waiting = session.diagnosticsSettled().finally(() => (settled = true));
    server.push({
      method: "textDocument/publishDiagnostics",
      params: { uri: URI, version: 99, diagnostics: [] },
    });
    server.push({
      method: "textDocument/publishDiagnostics",
      params: {
        uri: URI,
        version: 2,
        diagnostics: [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            message: "m",
            severity: 2,
          },
          { range: "nonsense", message: "dropped" },
          {
            range: { start: { line: -1, character: 0 }, end: { line: 0, character: 0 } },
            message: "dropped too",
          },
        ],
      },
    });
    // A turn of the event loop, not a time: the wait would end by itself too, a second later.
    await new Promise((turn) => setImmediate(turn));
    expect(settled).toBe(true);
    const result = await waiting;
    expect(result).toMatchObject({ version: 2, items: [{ message: "m", severity: 2 }] });
    expect(result.items).toHaveLength(1);
  });

  it("answers diagnosticsSettled with an abort", async () => {
    const server = fake({ textDocumentSync: 1 });
    const session = await sessionOver(server.channel, URI, "toy", "a");
    const controller = new AbortController();
    const waiting = session.diagnosticsSettled({ signal: controller.signal });
    controller.abort(new Error("stop"));
    await expect(waiting).rejects.toThrow("stop");
  });
});

describe("the session's queries, with a server written for the test", () => {
  const caps = {
    textDocumentSync: 1,
    documentHighlightProvider: true,
    foldingRangeProvider: true,
    referencesProvider: true,
    documentFormattingProvider: true,
    documentRangeFormattingProvider: true,
    renameProvider: true,
    codeActionProvider: { resolveProvider: true },
    inlayHintProvider: true,
  };
  const range = (a: number, b: number) => ({
    start: { line: 0, character: a },
    end: { line: 0, character: b },
  });

  async function open(
    handlers: Record<string, Handler>,
    text = "let x = 1",
    over: Record<string, unknown> = {},
  ): Promise<LspSession> {
    const server = fake({ ...caps, ...over }, handlers);
    return sessionOver(server.channel, URI, "toy", text);
  }

  it("reads the hidden text after the code, and gives the editor nothing of it (D152)", async () => {
    // The reader's code, then a line break, the terminator and the hidden text.
    const code = "let x = 1";
    const suffix = "\n;;\nassert x\n";
    const at = (line: number, a: number, b: number) => ({
      start: { line, character: a },
      end: { line, character: b },
    });
    const server = fake(caps, {
      "textDocument/documentHighlight": () => [{ range: at(0, 4, 5) }, { range: at(2, 7, 8) }],
      "textDocument/references": () => [
        { uri: URI, range: at(0, 4, 5) },
        { uri: URI, range: at(2, 7, 8) },
        { uri: "playground:///t/other.toy", range: at(2, 0, 1) },
      ],
      "textDocument/foldingRange": () => [
        { startLine: 0, endLine: 0 },
        { startLine: 0, endLine: 2 },
      ],
      "textDocument/formatting": () => [{ range: at(2, 0, 6), newText: "assert" }],
      "textDocument/inlayHint": () => [
        {
          position: { line: 0, character: 5 },
          label: [0, 2].map((line) => ({
            value: "x",
            location: { uri: URI, range: at(line, 7, 8) },
          })),
        },
      ],
    });
    const session = await sessionOver(server.channel, URI, "toy", code + suffix);
    session.update(code + suffix, suffix.length);
    expect(await session.highlights({ line: 0, character: 4 })).toEqual([
      { range: at(0, 4, 5), kind: "text" },
    ]);
    // The server reads the whole program.
    expect(server.seen.map((m) => m.method)).toContain("textDocument/didOpen");
    const opened = server.seen.find((m) => m.method === "textDocument/didOpen");
    expect(opened?.params).toMatchObject({ textDocument: { text: code + suffix } });
    expect((await session.references({ line: 0, character: 4 })).map((l) => l.uri)).toEqual([
      URI,
      "playground:///t/other.toy",
    ]);
    expect(await session.foldingRanges()).toEqual([{ startLine: 0, endLine: 0 }]);
    // A part of a hint keeps its words, and leads only to what the editor shows (D253).
    expect((await session.inlayHints()).hints[0]?.parts).toEqual([
      { value: "x", location: { uri: URI, range: at(0, 7, 8) } },
      { value: "x" },
    ]);
    // An answer is for the whole text, or for what an editor shows of it, which keeps the rest.
    expect(session.isCurrent(1, code + suffix)).toBe(true);
    expect(session.isCurrent(1, code)).toBe(true);
    expect(session.isCurrent(1, "let x = 2")).toBe(false);
    session.show(code);
    expect(session.text).toBe(code + suffix);
    // A diagnostic in the hidden text is left out; one that reaches it ends with the code.
    server.push({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: {
        uri: URI,
        version: 1,
        diagnostics: [
          { range: at(2, 0, 6), message: "hidden" },
          {
            range: { start: { line: 0, character: 8 }, end: { line: 2, character: 3 } },
            message: "spans",
          },
        ],
      },
    });
    await settle();
    expect(session.diagnostics.items).toEqual([{ range: at(0, 8, 9), message: "spans" }]);
    // The text is shown now (D197), the same text: what was left out is the reader's, with no new
    // publish.
    session.update(code + suffix, 0);
    expect(session.diagnostics.items).toEqual([
      { range: at(2, 0, 6), message: "hidden" },
      {
        range: { start: { line: 0, character: 8 }, end: { line: 2, character: 3 } },
        message: "spans",
      },
    ]);
    session.update(code + suffix, suffix.length);
    expect(session.diagnostics.items).toEqual([{ range: at(0, 8, 9), message: "spans" }]);
  });

  it("reduces and validates what the server says", async () => {
    const session = await open({
      "textDocument/documentHighlight": () => [
        { range: range(4, 5), kind: 3 },
        { range: range(8, 9) },
        { range: "x" },
      ],
      "textDocument/foldingRange": () => [
        { startLine: 0, endLine: 3, kind: "region" },
        { startLine: 5, endLine: 2 },
        { startLine: "a", endLine: 1 },
      ],
      "textDocument/references": () => [{ uri: URI, range: range(4, 5) }, { uri: 5 }],
      "textDocument/formatting": () => [{ range: range(0, 3), newText: "LET" }, { newText: 3 }],
    });
    expect(await session.highlights({ line: 0, character: 4 })).toEqual([
      { range: range(4, 5), kind: "write" },
      { range: range(8, 9), kind: "text" },
    ]);
    expect(await session.foldingRanges()).toEqual([{ startLine: 0, endLine: 3, kind: "region" }]);
    expect(await session.references({ line: 0, character: 4 })).toHaveLength(1);
    const formatted = await session.format();
    expect(formatted?.edits).toEqual([{ range: range(0, 3), newText: "LET" }]);
    expect(session.isCurrent(formatted?.version ?? 0, "let x = 1")).toBe(true);
    session.update("changed");
    expect(session.isCurrent(formatted?.version ?? 0, "changed")).toBe(false);
  });

  it("asks for a range's formatting when given one, and renames with a workspace edit for this document", async () => {
    const seen: unknown[] = [];
    const session = await open({
      "textDocument/rangeFormatting": ({ options }) => {
        seen.push(options);
        return [];
      },
      "textDocument/rename": () => ({
        documentChanges: [
          { textDocument: { uri: URI, version: 1 }, edits: [{ range: range(4, 5), newText: "y" }] },
        ],
      }),
    });
    // One step as the manifest writes it (`editor.indentUnit`).
    for (const unit of [undefined, "\t", "    "]) {
      session.indentUnit = unit;
      await session.format({ start: { line: 0, character: 0 }, end: { line: 0, character: 3 } });
    }
    expect(seen).toEqual([
      { tabSize: 2, insertSpaces: true },
      { tabSize: 4, insertSpaces: false },
      { tabSize: 4, insertSpaces: true },
    ]);
    const renamed = await session.rename({ line: 0, character: 4 }, "y");
    expect(renamed && session.editsFor(renamed.edit)).toEqual([
      { range: range(4, 5), newText: "y" },
    ]);
  });

  it("asks the prepare step before a rename: its range and name, none when the server leaves them to the host, a refusal when there is no symbol", async () => {
    const renames: string[] = [];
    const handlers = {
      "textDocument/prepareRename": (p: Record<string, unknown>) => {
        const at = (p["position"] as { character: number }).character;
        return at === 4 ? { range: range(4, 5), placeholder: "x" } : at === 0 ? range(0, 3) : null;
      },
      "textDocument/rename": (p: Record<string, unknown>) => {
        renames.push(String(p["newName"]));
        return { changes: { [URI]: [{ range: range(4, 5), newText: String(p["newName"]) }] } };
      },
    };
    const prepared = await open(handlers, "let x = 1", {
      renameProvider: { prepareProvider: true },
    });
    expect(await prepared.prepareRename({ line: 0, character: 4 })).toEqual({
      range: range(4, 5),
      placeholder: "x",
    });
    expect(await prepared.prepareRename({ line: 0, character: 0 })).toEqual({ range: range(0, 3) });
    expect(await prepared.prepareRename({ line: 0, character: 8 })).toBeNull();
    // No symbol there: the rename itself is never asked.
    expect(await prepared.rename({ line: 0, character: 8 }, "z")).toBeNull();
    expect(renames).toEqual([]);
    expect(await prepared.rename({ line: 0, character: 4 }, "y")).not.toBeNull();
    expect(renames).toEqual(["y"]);
    // A server with no prepare step leaves the range and the name to the host; one with no rename says no.
    expect(await (await open(handlers)).prepareRename({ line: 0, character: 8 })).toEqual({});
    expect(
      await (await open(handlers, "let x = 1", { renameProvider: false })).prepareRename({
        line: 0,
        character: 4,
      }),
    ).toBeNull();
  });

  it("refuses a workspace edit for another document or one that creates files", async () => {
    const session = await open({
      "textDocument/rename": () => ({
        changes: {
          [URI]: [{ range: range(0, 1), newText: "a" }],
          "playground:///other": [{ range: range(0, 1), newText: "b" }],
        },
      }),
    });
    const answer = await session.rename({ line: 0, character: 0 }, "a");
    expect(answer && session.editsFor(answer.edit)).toBeNull();
    expect(session.editsFor({ changes: { [URI]: [] }, unsupported: true })).toBeNull();
  });

  it("offers a code action's edit, resolves one that needs it, and drops a bare command", async () => {
    const edit = { changes: { [URI]: [{ range: range(0, 3), newText: "const" }] } };
    const session = await open({
      "textDocument/codeAction": () => [
        { title: "Direct", kind: "quickfix", edit },
        { title: "Lazy", data: { id: 1 } },
        { title: "Command", command: { title: "c", command: "x" } },
        { title: "Bare", command: "x" },
      ],
      "codeAction/resolve": (a) => ({ ...a, edit }),
    });
    const actions = await session.codeActions(range(0, 3));
    expect(actions.map((a) => [a.title, a.edit !== undefined, a.hasCommand])).toEqual([
      ["Direct", true, false],
      ["Lazy", true, false],
      ["Command", false, true],
    ]);
  });

  it("asks for the text of a file of the server's own, by the schemes it names, and of no document of the page (D187)", async () => {
    const asked: unknown[] = [];
    const answers: Record<string, Handler> = {
      "workspace/textDocumentContent": ({ uri }) => {
        asked.push(uri);
        return uri === "playground://outside/list" ? { text: "let map = 1" } : { text: 7 };
      },
    };
    const session = await open(answers, "x", {
      workspace: { textDocumentContent: { schemes: ["playground"] } },
    });
    expect(await session.fileText("playground://outside/list")).toBe("let map = 1");
    expect(await session.fileText("playground://outside/")).toBeNull();
    expect(asked).toHaveLength(2);
    for (const uri of ["playground:///t/other.echo", "file:///etc/list", "list"])
      expect(await session.fileText(uri)).toBeNull();
    expect(await (await open(answers)).fileText("playground://outside/list")).toBeNull();
    expect(asked).toHaveLength(2);
  });

  it("marks the references in the document where the server has no highlights of its own", async () => {
    const elsewhere = { uri: "playground:///t/other.echo", range: range(4, 5) };
    const answers = {
      "textDocument/references": () => [{ uri: URI, range: range(4, 5) }, elsewhere],
    };
    const session = await open(answers, "let x = 1", { documentHighlightProvider: false });
    expect(session.capabilities.highlight).toBe(true);
    expect(await session.highlights({ line: 0, character: 4 })).toEqual([
      { range: range(4, 5), kind: "text" },
    ]);
  });

  it("answers nothing, not an error, when the server says the document moved on", async () => {
    const session = await open({
      "textDocument/documentHighlight": () => {
        throw Object.assign(new Error("moved"), { code: -32801 });
      },
    });
    expect(await session.highlights({ line: 0, character: 0 })).toEqual([]);
  });

  it("answers the server's own requests: harmless ones yes, edits to this document only", async () => {
    const server = fake(caps);
    const link = linkOver(server.channel);
    const connection = await LspConnection.start(link);
    const session = connection.open(URI, "toy", "let x = 1", link);
    const applied: unknown[] = [];
    let takes = true;
    session.applier = (edits) => (takes ? () => applied.push(edits) : undefined);
    const ask = (id: string, method: string, params: object) => server.push({ id, method, params });
    ask("srv-1", "workspace/configuration", { items: [{}, {}] });
    ask("srv-2", "window/workDoneProgress/create", { token: 1 });
    ask("srv-3", "workspace/applyEdit", {
      edit: { changes: { [URI]: [{ range: range(0, 3), newText: "LET" }] } },
    });
    ask("srv-4", "workspace/applyEdit", {
      edit: { changes: { "playground:///other": [{ range: range(0, 3), newText: "LET" }] } },
    });
    ask("srv-5", "workspace/applyEdit", {
      edit: { documentChanges: [{ kind: "create", uri: "x" }] },
    });
    await settle();
    expect(server.responses.map((r) => r.result)).toMatchObject([
      [null, null],
      null,
      { applied: true },
      { applied: false },
      { applied: false },
    ]);
    expect(applied).toHaveLength(1);
    // One that the document's owner refuses changes nothing, in any document.
    const other = connection.open("playground:///other", "toy", "let x = 1", link);
    other.applier = (edits) => () => applied.push(edits);
    takes = false;
    const edits = [{ range: range(0, 3), newText: "LET" }];
    ask("srv-6", "workspace/applyEdit", {
      edit: { changes: { [other.uri]: edits, [URI]: edits } },
    });
    await settle();
    expect(server.responses.at(-1)?.result).toEqual({
      applied: false,
      failureReason: "the edit reaches text that the reader may not change",
    });
    expect(applied).toHaveLength(1);
  });

  it("answers the server's own requests whether a document is open or not, while a playground that spoke to it is there (D133)", async () => {
    const server = fake(caps);
    const engine = linkOver(server.channel);
    /** A playground's connection to the engine: its own handlers, gone when it closes. */
    const playground = () => {
      const offs: (() => void)[] = [];
      const on: typeof engine.on = (row, handler) => {
        const off = engine.on(row, handler);
        offs.push(off);
        return off;
      };
      return {
        link: { ...engine, on },
        close: () => {
          for (const off of offs.splice(0)) off();
        },
      };
    };
    const [a, b] = [playground(), playground()];
    const connection = await LspConnection.start(a.link);
    let n = 0;
    const ask = (method: string, params?: object) =>
      server.push({ id: `srv-${++n}`, method, ...(params ? { params } : {}) });
    const asked = () =>
      settle().then(() =>
        server.responses.splice(0).map((r) => [r.id, "result" in r ? r.result : r]),
      );
    // No document open yet.
    ask("workspace/configuration", { items: [{}] });
    ask("client/registerCapability", { registrations: [] });
    ask("window/showMessageRequest", { type: 3, message: "?" });
    expect(await asked()).toEqual([
      ["srv-1", [null]],
      ["srv-2", null],
      ["srv-3", null],
    ]);
    // The playground that started the session goes; the other one's document closes.
    const first = connection.open(URI, "toy", "a", a.link);
    const second = connection.open("playground:///t/other.toy", "toy", "b", b.link);
    first.close();
    a.close();
    second.close();
    ask("workspace/configuration", { items: [{}, {}] });
    ask("window/workDoneProgress/create", { token: 1 });
    ask("workspace/workspaceFolders");
    ask("workspace/applyEdit", { edit: { changes: { [URI]: [] } } });
    expect(await asked()).toEqual([
      ["srv-4", [null, null]],
      ["srv-5", null],
      ["srv-6", null],
      ["srv-7", { applied: false, failureReason: "only this document may be edited" }],
    ]);
    connection.close();
    engine.close();
  });

  it("answers a server that asks before it answers initialize at once, and is not held (D133)", async () => {
    const [page, worker] = pair();
    const early: unknown[] = [];
    worker.subscribe((text) => {
      const m = JSON.parse(text) as { id?: unknown; method?: string; error?: unknown };
      if (m.method === "initialize") {
        // It answers initialize only once its own request is answered.
        const answer = () =>
          worker.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { capabilities: {} } }));
        const heard = (reply: string) => {
          early.push(JSON.parse(reply));
          worker.unsubscribe(heard);
          answer();
        };
        worker.subscribe(heard);
        worker.send(
          JSON.stringify({
            jsonrpc: "2.0",
            id: "early",
            method: "window/showMessageRequest",
            params: { type: 3, message: "?" },
          }),
        );
      }
    });
    const link = linkOver(page);
    await LspConnection.start(link, { timeoutMs: 1000 });
    expect(early).toEqual([expect.objectContaining({ jsonrpc: "2.0", id: "early" })]);
    link.close();
  });
});
