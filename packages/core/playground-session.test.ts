/**
 * The model on the language-server session (docs/plan.md D85): the queries
 * work with no editor, in the reader's code terms, over the echo package's
 * worker and over servers written for the test.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../protocol/index.ts";
import type { Channel } from "../kernel/channel.ts";
import type { EngineState } from "../kernel/engine.ts";
import { readerToken } from "../kernel/node.ts";
import { echoServer, fake, type Handler } from "./lsp-fake.ts";
import type { EditorAdapter } from "./editor.ts";
import type { ServerSide } from "./features/lsp.editor.ts";
import { createPlayground, type PlaygroundModel, type PlaygroundOptions } from "./facade.ts";
import { fakeLanguage, fakeRegistry } from "./kernel-fake.ts";

// The kernel's connection runs for real, over each rig's registry (by scope): the session
// initializes and syncs through it.
const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));
let rigs = 0;

// The editor's part, whose chunk the test holds back: the commands it was asked to run.
const part = vi.hoisted(() => ({ in: Promise.resolve(), asked: [] as string[], refused: 0 }));
vi.mock("./features/lsp.editor.ts", () => ({
  serverPart: async (_session: unknown, side: ServerSide) => {
    await part.in;
    return () => {
      side.mounted({
        run: async (name) => part.asked.push(name) > 0,
        refused: () => void part.refused++,
      });
      return [];
    };
  },
}));

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

class Engine {
  state: EngineState = { kind: "idle" };
  readonly listeners = new Set<(s: EngineState) => void>();
  readonly download = { variant: 0, runtime: "wasm", bytes: 1 };
  stuck() {
    return false;
  }
  downloadOf() {
    return this.download;
  }
  readonly remoteWorkers: string[] = [];
  readonly remote = undefined;
  readonly negotiated = { host: [], worker: [] };
  readonly channel: Channel;
  constructor(channel: Channel) {
    this.channel = channel;
  }
  onState(h: (s: EngineState) => void) {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }
  set(state: EngineState) {
    this.state = state;
    for (const h of [...this.listeners]) h(state);
  }
  async activate() {
    this.set({ kind: "ready", variant: 0 });
  }
  release() {}
  async reset() {}
  close() {
    this.set({ kind: "idle" });
  }
}

const toyManifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["lsp"], variants: [] }],
  outputs: [],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

function rig(
  channel: Channel,
  manifest: Manifest,
  options: Partial<PlaygroundOptions> = {},
): { pg: PlaygroundModel; engine: Engine } {
  const engine = new Engine(channel);
  const language = fakeLanguage({ manifest, engine });
  const scope = `rig-${++rigs}`;
  fakes.set(
    scope,
    fakeRegistry(async () => language),
  );
  const pg = createPlayground({
    language: "toy",
    code: "let x = 1",
    scope,
    ...options,
  });
  cleanups.push(() => pg.dispose());
  return { pg, engine };
}

/** The uri the model opened its document under, from a request. */
const uri = (p: Record<string, unknown>) => (p["textDocument"] as { uri: string }).uri;

const range = (line: number, a: number, b: number) => ({
  start: { line, character: a },
  end: { line, character: b },
});

describe("the model on the session, over the echo package", () => {
  it("answers queries with no editor, in the reader's code, once the server runs", async () => {
    const echo = await echoServer();
    cleanups.push(() => echo.terminate());
    const { pg } = rig(echo.channel, echo.manifest, { setup: "setup line", code: "Echo keys" });
    await pg.ready;
    // Nothing runs yet: queries answer nothing, and no capability is offered.
    expect(await (await pg.feature("lsp")).hover(0)).toBeNull();
    expect(pg.snapshot.capabilities.hover).toBe(false);
    expect(pg.snapshot.capabilities.hover).toBe(false);
    await pg.activate();
    expect(pg.state.server).toBe("ready");
    expect(pg.snapshot.capabilities).toMatchObject({
      hover: true,
      completion: true,
      format: false,
    });
    expect(pg.snapshot.capabilities.hover).toBe(true);

    const hover = await (await pg.feature("lsp")).hover(1);
    expect(hover?.text).toBe("echo: 20 characters");
    expect(hover?.html).toContain("echo: 20 characters");
    expect(
      (await (await pg.feature("lsp")).complete({ line: 0, character: 0 })).map((c) => c.label),
    ).toEqual(["echo", "shout", "echo-back"]);
    expect((await (await pg.feature("lsp")).signatureHelp(0))?.signatures[0]?.label).toBe(
      "echo(text)",
    );
    // The server's hint is on the document's second line; the reader's code starts there.
    expect(await (await pg.feature("lsp")).inlayHints()).toEqual([
      { position: { line: 0, character: 9 }, label: ": 9", paddingLeft: true },
    ]);
    const [where] = await (await pg.feature("lsp")).definition(3);
    // The echo server points at the document's first line: the hidden setup.
    expect(where).toMatchObject({ own: true, range: { part: "setup" } });
    // Nothing offered, nothing asked.
    expect(await (await pg.feature("lsp")).foldingRanges()).toEqual([]);
    expect(await (await pg.feature("lsp")).format()).toBe(false);
    expect(await (await pg.feature("lsp")).rename(0, "x")).toBe(0);
  });

  it("settles diagnostics for the document now, in code terms, without an editor", async () => {
    const echo = await echoServer();
    cleanups.push(() => echo.terminate());
    const { pg } = rig(echo.channel, echo.manifest, { setup: "ok", code: "fine" });
    await pg.activate();
    pg.code = "fine\n!wrong";
    const events: number[] = [];
    pg.addEventListener("playground-diagnostics", (e) => events.push(e.detail.diagnostics.length));
    const settled = await (await pg.feature("lsp")).diagnosticsSettled();
    expect(settled.map((d) => [d.message, d.range.start.line])).toEqual([["a bang", 1]]);
    expect(pg.snapshot.diagnostics).toEqual(settled);
    expect(events.at(-1)).toBe(1);
  }, 10_000);

  it("reads the hidden text after the code, and shows none of its diagnostics (D152)", async () => {
    const echo = await echoServer();
    cleanups.push(() => echo.terminate());
    const { pg } = rig(echo.channel, echo.manifest, { code: "fine" });
    pg.use({
      name: "acme.after",
      install: (host) => {
        host.document.contribute(() => ({
          after: [{ name: "check", code: "!hidden", provenance: "site" }],
        }));
      },
    });
    await pg.activate();
    pg.code = "fine\n!wrong";
    const settled = await (await pg.feature("lsp")).diagnosticsSettled();
    // The bang of the hidden text is the server's, not the reader's: only the code's is shown.
    expect(settled.map((d) => [d.message, d.range.start.line])).toEqual([["a bang", 1]]);
    expect(pg.snapshot.diagnostics).toEqual(settled);
  }, 10_000);

  it("tells the package the new text before a run", async () => {
    const echo = await echoServer();
    cleanups.push(() => echo.terminate());
    const { pg } = rig(echo.channel, echo.manifest, { code: "a" });
    await pg.activate();
    pg.code = "Echo again";
    expect((await (await pg.feature("lsp")).hover(0))?.text).toBe("echo: 10 characters");
  });

  it("gives the session the page's locale for the worker's initialize (D81, D84)", async () => {
    const echo = await echoServer();
    cleanups.push(() => echo.terminate());
    const sent: string[] = [];
    const channel: Channel = {
      send: (text) => {
        sent.push(text);
        echo.channel.send(text);
      },
      subscribe: (h) => echo.channel.subscribe(h),
      unsubscribe: (h) => echo.channel.unsubscribe(h),
    };
    const { pg } = rig(channel, echo.manifest, { locale: "de" });
    await pg.activate();
    const init = sent
      .map((t) => JSON.parse(t) as { method?: string; params?: { locale?: string } })
      .find((m) => m.method === "initialize");
    expect(init?.params?.locale).toBe("de");
    expect(pg.state.server).toBe("ready");
  });
});

describe("the model's edits from the server", () => {
  const caps = {
    textDocumentSync: 1,
    documentFormattingProvider: true,
    renameProvider: true,
    codeActionProvider: true,
    foldingRangeProvider: true,
    completionProvider: {},
  };

  async function active(
    handlers: Record<string, Handler>,
    options: Partial<PlaygroundOptions> = {},
  ) {
    const server = fake(caps, handlers);
    const { pg } = rig(server.channel, toyManifest, options);
    await pg.activate();
    return { pg, server };
  }

  it("lets the server edit no document whose text it was never sent (D115)", async () => {
    const server = fake(caps);
    const engine = new Engine(server.channel);
    const language = fakeLanguage({ manifest: toyManifest, engine });
    const scope = `rig-${++rigs}`;
    fakes.set(
      scope,
      fakeRegistry(async () => language),
    );
    const [a, b] = ["let a = 1", "let b = 2"].map((code) => {
      const pg = createPlayground({ language: "toy", code, scope });
      cleanups.push(() => pg.dispose());
      return pg;
    });
    const [pa, pb] = [a as PlaygroundModel, b as PlaygroundModel];
    await Promise.all([pa.ready, pb.ready]);
    // Another's change makes B's text foreign; the reader never pressed for it, so its open is held back.
    pb.applyChanges([{ from: 0, to: 0, insert: "x" }]);
    await pa.activate();
    await pb.activate();
    await new Promise((r) => setTimeout(r, 20));
    const opened = server.seen
      .filter((m) => m.method === "textDocument/didOpen")
      .map((m) => uri(m.params));
    expect(opened).toHaveLength(1);
    // Every document URI the page could have: only the one the server was sent is edited.
    const uris = [
      ...new Set([...opened, ...[1, 2, 3, 4, 5, 6].map((n) => `playground:///${n}/main.toy`)]),
    ];
    for (const [i, at] of uris.entries())
      server.push({
        id: `edit-${i}`,
        method: "workspace/applyEdit",
        params: { edit: { changes: { [at]: [{ range: range(0, 0, 3), newText: "LET" }] } } },
      });
    await new Promise((r) => setTimeout(r, 20));
    const applied = server.responses.filter((r) => (r.result as { applied?: boolean })?.applied);
    expect(applied).toHaveLength(1);
    expect([pa.code, pb.code]).toEqual(["LET a = 1", "xlet b = 2"]);
  });

  it("lets the server edit a document only while it holds its current text (D115)", async () => {
    const server = fake(caps);
    const { pg } = rig(server.channel, toyManifest, { code: "let a = 1" });
    await pg.ready;
    // A foreign text the reader pressed for: the server is sent it.
    pg.applyChanges([{ from: 0, to: 0, insert: "x" }]);
    await pg.activate({ by: readerToken() });
    const told = () =>
      server.seen
        .filter((m) => m.method.startsWith("textDocument/did"))
        .map((m) => JSON.stringify(m.params));
    await vi.waitFor(() => expect(told().join()).toContain("xlet a = 1"));
    // Another's change, which nobody pressed for, is held back; the server still has the old text.
    pg.applyChanges([{ from: 0, to: 4, insert: "SECRET" }]);
    await (await pg.feature("lsp")).hover(0).catch(() => {});
    expect(told().join()).not.toContain("SECRET");
    const at = uri(server.seen.find((m) => m.method === "textDocument/didOpen")?.params ?? {});
    server.push({
      id: "edit",
      method: "workspace/applyEdit",
      params: { edit: { changes: { [at]: [{ range: range(0, 0, 4), newText: "LET" }] } } },
    });
    await vi.waitFor(() => expect(server.responses.at(-1)?.id).toBe("edit"));
    expect(server.responses.at(-1)?.result).toMatchObject({ applied: false });
    expect(pg.code).toBe("SECRET a = 1");
  });

  it("lets no server edit read-only code", async () => {
    const server = fake(caps);
    const { pg } = rig(server.channel, toyManifest, { code: "let a = 1", readOnly: true });
    await pg.activate();
    await (await pg.feature("lsp")).hover(0).catch(() => {});
    const at = uri(server.seen.find((m) => m.method === "textDocument/didOpen")?.params ?? {});
    server.push({
      id: "edit",
      method: "workspace/applyEdit",
      params: { edit: { changes: { [at]: [{ range: range(0, 0, 3), newText: "LET" }] } } },
    });
    await vi.waitFor(() => expect(server.responses.at(-1)?.id).toBe("edit"));
    expect(server.responses.at(-1)?.result).toMatchObject({ applied: false });
    expect([pg.code, pg.provenance]).toEqual(["let a = 1", "site"]);
  });

  it("formats the code as the reader's edit, and the hidden code around it never", async () => {
    let edits: unknown[] = [{ range: range(1, 0, 3), newText: "LET" }];
    const { pg } = await active(
      {
        "textDocument/formatting": () => edits,
        "textDocument/completion": () =>
          [1, 0].map((line) => ({
            label: "sin",
            additionalTextEdits: [{ range: range(line, 0, 0), newText: "use m\n" }],
          })),
      },
      { setup: "hidden", code: "let x = 1" },
    );
    // So is what a completion changes elsewhere (D187).
    const items = await (await pg.feature("lsp")).complete(0);
    expect(items).toEqual([
      { label: "sin", insertText: "sin", changes: [{ from: 0, to: 0, insert: "use m\n" }] },
      { label: "sin", insertText: "sin" },
    ]);
    const changes: unknown[] = [];
    pg.addEventListener("playground-change", (e) => changes.push(e.detail.by));
    expect(await (await pg.feature("lsp")).format()).toBe(true);
    expect(pg.code).toBe("LET x = 1");
    expect(changes).toEqual(["reader"]);
    // The spaces it changes in the setup's line are left out.
    edits = [
      { range: range(0, 6, 6), newText: "  " },
      { range: range(1, 0, 1), newText: "l" },
    ];
    expect(await (await pg.feature("lsp")).format()).toBe(true);
    expect(pg.code).toBe("lET x = 1");
    // A word it changes there, or a line of both, which is neither's: nothing changes.
    for (const refused of [
      [
        { range: range(0, 0, 1), newText: "H" },
        { range: range(1, 0, 1), newText: "L" },
      ],
      [
        {
          range: { start: { line: 0, character: 6 }, end: { line: 1, character: 1 } },
          newText: "L",
        },
      ],
    ]) {
      edits = refused;
      expect(await (await pg.feature("lsp")).format()).toBe(false);
      expect(pg.code).toBe("lET x = 1");
    }
    // An editor says so, once it shows the session.
    expect(part.refused).toBe(0);
    const editor = {
      text: () => "lET x = 1",
      selection: () => ({ from: 0, to: 0 }),
      setPrefix: () => {},
      destroy: () => {},
      extend: () => ({ set: () => {}, remove: () => {} }),
    } as unknown as EditorAdapter;
    await pg.attach({} as HTMLElement, { editor: () => editor });
    await vi.waitFor(async () => {
      expect(await (await pg.feature("lsp")).format()).toBe(false);
      expect(part.refused).toBeGreaterThan(0);
    });
    // A read-only playground is not edited.
    const ro = await active({ "textDocument/formatting": () => [] }, { readOnly: true });
    expect(await (await ro.pg.feature("lsp")).format()).toBe(false);
  });

  it("gives a completion's text, and where one goes on in it (D207)", async () => {
    const newText = `if $1 {\n\t\${2|a,b|}\n}`;
    const { pg } = await active(
      {
        "textDocument/completion": () => [
          { label: "if", insertText: newText, insertTextFormat: 2 },
          { label: "as is", insertText: newText, insertTextFormat: 2, insertTextMode: 1 },
          { label: "f", insertText: "f()$0", insertTextFormat: 2 },
          { label: "plain", insertText: "a\n$1" },
        ],
      },
      { setup: "hidden", code: "  i" },
    );
    const items = await (await pg.feature("lsp")).complete(3);
    const [first, second, ...others] = items;
    // Its further lines are indented as the line it goes into, unless the server says otherwise.
    expect(first).toEqual({
      label: "if",
      insertText: "if  {\n    a\n  }",
      places: [
        { ranges: [{ from: 3, to: 3 }] },
        { ranges: [{ from: 10, to: 11 }], choices: ["a", "b"] },
        { ranges: [{ from: 15, to: 15 }] },
      ],
    });
    expect(second?.insertText).toBe("if  {\n\ta\n}");
    expect(others).toEqual([
      { label: "f", insertText: "f()" },
      { label: "plain", insertText: "a\n  $1" },
    ]);
  });

  it("renames, counting the edits, and offers fixes that only apply to the code they were made for", async () => {
    const { pg } = await active(
      {
        "textDocument/rename": (p) => ({
          changes: {
            [uri(p)]: [
              { range: range(0, 4, 5), newText: "y" },
              { range: range(0, 8, 9), newText: "y" },
            ],
          },
        }),
        "textDocument/codeAction": (p) => [
          {
            title: "Use const",
            kind: "quickfix",
            isPreferred: true,
            edit: {
              changes: {
                [uri(p)]: [{ range: range(0, 0, 3), newText: "const" }],
              },
            },
          },
          { title: "Run something", command: { title: "x", command: "x" } },
        ],
        "textDocument/foldingRange": () => [{ startLine: 0, endLine: 2 }],
      },
      { code: "let x = x" },
    );
    // The test's uri depends on the model's serial: read it from what the session opened.
    const actions = await (await pg.feature("lsp")).codeActions({ from: 0, to: 3 });
    expect(actions.map((a) => a.title)).toEqual(["Use const"]);
    expect(await (await pg.feature("lsp")).applyCodeAction(actions[0] as never)).toBe(true);
    expect(pg.code).toBe("const x = x");
    // The code moved on: the same action is stale.
    expect(await (await pg.feature("lsp")).applyCodeAction(actions[0] as never)).toBe(false);
    expect(await (await pg.feature("lsp")).rename(4, "y")).toBe(2);
    expect(await (await pg.feature("lsp")).foldingRanges()).toEqual([{ startLine: 0, endLine: 2 }]);
  });

  it("keeps the toolbar's Rename pressed before the editor has the session's part (D94)", async () => {
    let arrive = () => {};
    part.in = new Promise<void>((resolve) => (arrive = resolve));
    const { pg } = await active({});
    const lsp = await pg.feature("lsp");
    // No editor: nothing can ask the reader, now or later.
    expect(await lsp.command("rename")).toBe(false);
    const editor = {
      text: () => "let x = 1",
      selection: () => ({ from: 0, to: 0 }),
      setPrefix: () => {},
      destroy: () => {},
      extend: () => ({ set: () => {}, remove: () => {} }),
    } as unknown as EditorAdapter;
    await pg.attach({} as HTMLElement, { editor: () => editor });
    expect(pg.state.server).toBe("ready");
    const pressed = lsp.command("rename");
    await new Promise((resolve) => setTimeout(resolve));
    expect(part.asked).toEqual([]);
    arrive();
    expect(await pressed).toBe(true);
    expect(part.asked).toEqual(["rename"]);
  });
});
