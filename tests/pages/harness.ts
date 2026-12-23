/**
 * The e2e harness page's script: loads packages through the real core
 * (openFrame, Engine) and exposes a small API on `window.harness` for
 * Playwright to drive. It is the page's only script, served as a file, so
 * the page's strict CSP holds.
 */
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { createEditor, type Editor } from "../../packages/core/editor.ts";
import { controlOf } from "../../packages/core/editor/keys.ts";
import { Engine } from "../../packages/kernel/engine.ts";
import { translate } from "../../packages/core/highlight-translate.ts";
import { type Grammar, Highlighter } from "../../packages/core/highlight.ts";
import { sessionExtensions } from "../../packages/core/editor-lsp.ts";
import { ALLOWED, ATTRIBUTES, htmlOf, toNodes } from "../../packages/kernel/html.ts";
import { LspConnection, type LspSession } from "../../packages/core/lsp-session.ts";
import { Client } from "../../packages/kernel/rpc.ts";
import { addStyleSheet, setDefaultStyles } from "../../packages/core/styles.ts";
import { openFrame } from "../../packages/kernel/sandbox.ts";
import type { FrameKind } from "../../packages/sandbox/frame/policy.ts";
import { connectSrc } from "../../packages/sandbox/network/policy.ts";
import { browserStorage } from "../../packages/core/storage.ts";
import { createPlayground } from "../../packages/core/facade.ts";
import { FEATURES } from "../../packages/core/features/table.ts";
import { createModel, type Model } from "../../packages/core/model/model.ts";
import type { PlaygroundUpdate } from "../../packages/core/model/types.ts";
import { createTranslator } from "../../packages/core/i18n.ts";
import { mountPlayground } from "../../packages/view/playground.ts";
import { regionContext } from "../../packages/view/regions.ts";
import { frozenFeature } from "../../packages/view/item.ts";
import {
  type CallOptions,
  type Calls,
  catalog,
  configure,
  drawInFrame,
  open,
  type Why,
} from "../../packages/kernel/index.ts";
import {
  formatIssues,
  type Item,
  METHOD,
  type Method,
  manifestSchema,
  type Policy,
  validate,
} from "../../packages/protocol/index.ts";

/** `index.json`: what the registry reads (packages/protocol/directory.ts). */
interface Index {
  packages: { id: string; path: string }[];
  frames: Record<Policy, string>;
  blobs: string;
  /** What the build was given (D105): the page here is configured the same, by reading it. */
  sandbox?: { network?: string[]; frames?: Record<Exclude<Policy, "render">, string> };
}

const engines = new Map<string, { engine: Engine; client: Client }>();
/** The playgrounds `editorPart` made, by the id of their editor's host. */
const playgrounds = new Map<string, Pick<Model, "update" | "publish">>();
const editors = new Map<string, Editor>();
const sessions = new Map<string, LspSession>();
/** What the page sent each engine, by method: for tests. */
const trace: string[] = [];
let index: Index | undefined;

/**
 * Loads a package's engine. `jsFallback` makes every probe fail, as in a
 * browser without the WebAssembly features, so that the engine takes each
 * worker's last variant. `brokenWasm` serves every `.wasm` file as bytes that
 * are not a module (and lists their hash), as in a browser that passes the
 * probes but cannot compile the module: the engine must fall back at start.
 */
async function load(id: string, options: { jsFallback?: boolean; brokenWasm?: boolean } = {}) {
  index ??= (await (await fetch("/index.json")).json()) as Index;
  const found = index;
  const entry = found.packages.find((p) => p.id === id);
  if (!entry) throw new Error(`${id} is not in index.json`);
  const base = packageBase(id);
  const blobs = new URL(found.blobs, new URL("/index.json", location.href));
  const raw: unknown = await (await fetch(new URL("manifest.json", base))).json();
  const result = validate(manifestSchema, raw);
  if (!result.ok) throw new Error(formatIssues(result.issues));
  const known = found.frames;
  const garbage = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 255]);
  if (options.brokenWasm) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", garbage));
    const hash = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
    for (const worker of result.value.workers)
      for (const variant of worker.variants)
        for (const file of variant.files)
          if (file.path.endsWith(".wasm")) Object.assign(file, { hash, bytes: garbage.length });
  }
  const engine = new Engine({
    manifest: result.value,
    base,
    blobs,
    ...(options.brokenWasm
      ? {
          fetch: async (url: URL) =>
            url.pathname.endsWith(".wasm") ? new Response(garbage) : fetch(url),
        }
      : {}),
    launch: (policy) => {
      // A directory built for a network list has frames for it, and the page expects that list.
      const network = found.sandbox?.network ?? [];
      const path =
        network.length > 0 ? (found.sandbox?.frames?.[policy] ?? known[policy]) : known[policy];
      return openFrame(new URL(path, location.href).href, { policy, extra: connectSrc(network) });
    },
    ...(options.jsFallback ? { missing: (probes: readonly string[]) => probes } : {}),
  });
  const client = new Client(engine.channel);
  const send = engine.channel.send;
  engine.channel.send = (message: string) => {
    trace.push(
      String((JSON.parse(message) as { method?: string; id?: unknown }).method ?? "response"),
    );
    send(message);
  };
  engines.set(id, { engine, client });
  return engine.download;
}

/** The package's directory, once `index.json` is read. */
function packageBase(id: string): URL {
  const entry = index?.packages.find((p) => p.id === id);
  if (!entry) throw new Error(`${id} is not loaded`);
  return new URL(entry.path, new URL("/index.json", location.href));
}

function get(id: string) {
  const found = engines.get(id);
  if (!found) throw new Error(`${id} is not loaded`);
  return found;
}

/** The remote the test server names, once the page has named it (`harness.playground`). */
let remoteNamed: Promise<void> | undefined;

/** Names the remote the test server says, as `test`: its URL, and its tickets from the server. */
async function nameRemote(): Promise<void> {
  const told = (await (await fetch("/__remote")).json()) as { url: string; ticket: boolean };
  const ticket = async () => (await fetch("/__ticket")).text();
  configure({
    remotes: { test: { url: told.url, prefer: "remote", ...(told.ticket ? { ticket } : {}) } },
  });
}

/** What `editorPart`'s feature draws at the start of the code: the rung it was made for. */
class RungMark extends WidgetType {
  readonly rung: string;
  constructor(rung: string) {
    super();
    this.rung = rung;
  }
  toDOM(): HTMLElement {
    const mark = document.createElement("span");
    mark.className = "test-part";
    mark.textContent = this.rung;
    return mark;
  }
}

/** `addStyleSheet` and `setDefaultStyles` are a second copy of the style registry (docs/styling.md). */
/**
 * The harness parses markup itself to compare trees. A page that enforces Trusted Types
 * (tests/trusted-types.spec.ts) lists this policy for it, as a site lists its own scripts'.
 */
let testPolicy: { createHTML(html: string): string } | undefined;
function typedByTest(html: string): string {
  const types = (
    window as unknown as {
      trustedTypes?: { createPolicy(name: string, rules: object): typeof testPolicy };
    }
  ).trustedTypes;
  if (types === undefined) return html;
  testPolicy ??= types.createPolicy("paidia-test", { createHTML: (text: string) => text });
  return testPolicy?.createHTML(html) ?? html;
}

const harness = {
  addStyleSheet,
  setDefaultStyles,
  load,
  /** `extra` joins the `initializationOptions` the package's server reads. */
  async activate(id: string, extra: Record<string, unknown> = {}) {
    const { engine, client } = get(id);
    await engine.activate();
    await client.request("initialize", {
      processId: null,
      rootUri: null,
      capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
      initializationOptions: { site: location.origin, ...extra },
    }).result;
    client.notify("initialized", {});
    return engine.state;
  },
  /**
   * Starts the workers of `roles` only (D113), through the engine, and initializes the page's
   * client on the first call; a later call for another role must not initialize again.
   */
  async activateRoles(id: string, roles: ("outputs" | "lsp")[], initialize = false) {
    const { engine, client } = get(id);
    await engine.activate(roles);
    if (initialize) {
      await client.request("initialize", {
        processId: null,
        rootUri: null,
        capabilities: { experimental: { playground: { version: 1, kinds: [] } } },
      }).result;
      client.notify("initialized", {});
    }
    return engine.state;
  },
  /** A request through the page's client of an engine: an editor query, say. */
  request(id: string, method: string, params: unknown) {
    return get(id).client.request(method, params).result;
  },
  open(id: string, uri: string, text: string) {
    get(id).client.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: id, version: 1, text },
    });
  },
  /**
   * An output's result: a run, or with a position an output on demand there. `input` is what an
   * output that `takes` it reads.
   */
  async run(
    id: string,
    uri: string,
    output = "run",
    at?: { line: number; character: number },
    input: { stdin?: string; argv?: string[] } = {},
  ) {
    const streamed: Item[] = [];
    const run = { output, textDocument: { uri }, ...input };
    const result = await get(id).engine.produce(
      at
        ? { ...run, trigger: "demand", range: { start: at, end: at } }
        : { ...run, trigger: "run" },
      (items) => streamed.push(...items),
    );
    return { streamed, result };
  },
  /** A button an item offered, pressed: the items it answers with. */
  async action(
    id: string,
    uri: string,
    output: string,
    item: string,
    action: string,
    args?: unknown,
  ) {
    const streamed: Item[] = [];
    const result = await get(id).engine.action(
      { output, textDocument: { uri }, item, action, ...(args === undefined ? {} : { args }) },
      (items) => streamed.push(...items),
    );
    return { streamed, result };
  },
  /**
   * An editor for a document of the package: highlighted at once, then
   * connected to the language server's session once the engine is active.
   */
  async editor(id: string, uri: string, text: string) {
    const { engine } = get(id);
    const grammar = (await (
      await fetch(new URL(engine.manifest.grammar.path, packageBase(id)))
    ).json()) as Grammar;
    let session: LspSession | undefined;
    const host = document.createElement("div");
    host.id = `editor-${id}`;
    document.body.append(host);
    const editor: Editor = createEditor({
      host,
      doc: text,
      highlighter: new Highlighter([grammar], { translate }),
      language: grammar.name,
      ...(engine.manifest.editor?.wordChars ? { wordChars: engine.manifest.editor.wordChars } : {}),
      // Run's key runs the engine here; no other control has a key on this page.
      onKey: (event) => {
        if (controlOf(event) !== "run") return false;
        // The session batches changes: send them before the run.
        session?.flush();
        const streamed: Item[] = [];
        void engine
          .produce({ output: "run", textDocument: { uri }, trigger: "run" }, (items) =>
            streamed.push(...items),
          )
          .then((r) => {
            host.dataset["ran"] = JSON.stringify({ ...r, streamed });
          });
        return true;
      },
    });
    editors.set(id, editor);
    await engine.activate();
    // The session on the engine, by the rows, as a model's connection speaks for its document.
    const owner = { uri };
    const synced = {
      [METHOD.didOpen.name]: METHOD.didOpen,
      [METHOD.didChange.name]: METHOD.didChange,
      [METHOD.didClose.name]: METHOD.didClose,
    };
    const connection = await LspConnection.start({
      call: ((row: Method, params: unknown, { signal, timeoutMs }: CallOptions = {}) =>
        engine.call(row, params, { signal, timeoutMs, owner })) as Calls["call"],
      on: (row, handler) => engine.serve(row, handler, owner),
      initialize: (params, timeoutMs) => engine.initialize(params, timeoutMs),
      sync: ({ method, params }) => {
        engine.sync(synced[method] as Method, params);
        return true;
      },
    });
    const opened = connection.open(uri, id, text);
    session = opened;
    sessions.set(id, opened);
    // The editor's one extension point (D138): no prefix here, so the code starts at 0.
    editor.extend(sessionExtensions(opened, 0, new Set()));
    return true;
  },
  /**
   * A playground of the package with a site's feature that adds an editor part (D138): a mark at
   * the start of the code that says the rung it was made for. Its editor goes into a new
   * element `#<host>`; `update` changes it.
   */
  async editorPart(id: string, host: string, options: { editor?: "basic" | "full" } = {}) {
    configure({ base: "/" });
    const pg = createModel({ language: id, code: 'echo "part"', ...options });
    pg.use({
      name: "test.part",
      install(feature) {
        feature.editor.part({
          codemirror: {
            load: async () => (context) =>
              EditorView.decorations.of(
                Decoration.set(
                  Decoration.widget({ widget: new RungMark(context.rung), side: -1 }).range(
                    context.codeStart,
                  ),
                ),
              ),
          },
        });
      },
    });
    const element = document.createElement("div");
    element.id = host;
    document.body.append(element);
    playgrounds.set(host, pg);
    await pg.attach(element);
  },
  /**
   * A playground of the package, drawn with its whole view (toolbar, outputs) into a new element
   * `#<host>`, as the element draws one. With `remote`, it runs on the remote the test server names (`/__remote`,
   * `startTestServer({ remote })`), every worker there first: the page configures it from its
   * server, never from its URL. Run then asks the reader before it sends the code.
   */
  async playground(
    id: string,
    host: string,
    options: { code?: string; remote?: boolean; toolbar?: string[] } = {},
  ) {
    const { code = "", remote = false, toolbar } = options;
    configure({ base: "/" });
    // The page names its remotes once, before a playground runs (D93).
    if (remote) {
      remoteNamed ??= nameRemote();
      await remoteNamed;
    }
    // The documented playground, with every feature its view draws, as the element makes it.
    const pg = createPlayground({ language: id, code, ...(remote ? { remote: "test" } : {}) });
    const element = document.createElement("div");
    element.id = host;
    document.body.append(element);
    playgrounds.set(host, pg);
    mountPlayground(element, pg, toolbar ? { toolbar } : {});
  },
  /** Names the file of proof states a build wrote for the playground (`Playground.publish`, D199). */
  publish(host: string, source: { states: 1; src: string; documentHash: string }) {
    playgrounds.get(host)?.publish(source);
  },
  update(host: string, changes: PlaygroundUpdate) {
    playgrounds.get(host)?.update(changes);
  },
  /** The server's hover for a position of an open document, as the editor asks. */
  async hover(id: string, _uri: string, line: number, character: number) {
    const session = sessions.get(id);
    if (!session) throw new Error(`${id} has no editor`);
    return session.hover({ line, character });
  },
  /**
   * The kernel's HTML sink (D111): the cleaned nodes as HTML, whether parsing that HTML again
   * gives the same tree, and each element or attribute outside the lists, in the nodes or in
   * the second parse.
   */
  toNodes(markup: string) {
    const nodes = toNodes(markup);
    const html = htmlOf(nodes);
    const inert = document.implementation.createHTMLDocument("");
    const first = inert.createElement("div");
    first.append(inert.importNode(nodes, true));
    const again = inert.createElement("div");
    again.innerHTML = typedByTest(html);
    const outside = [first, again].flatMap((box) =>
      [...box.querySelectorAll("*")].flatMap((el) => {
        const name = el.localName;
        if (el.namespaceURI !== "http://www.w3.org/1999/xhtml" || !ALLOWED.has(name))
          return [`<${name}>`];
        const keep = [
          ...(ATTRIBUTES["*"] ?? []),
          ...(ATTRIBUTES[name] ?? []),
          ...(name === "a" ? ["rel", "target"] : []),
        ];
        return [...el.attributes].flatMap((a) =>
          !keep.includes(a.name) || (a.name === "href" && !/^(https?:|#)/i.test(a.value.trim()))
            ? [`<${name} ${a.name}="${a.value}">`]
            : [],
        );
      }),
    );
    return { html, stable: first.isEqualNode(again), outside };
  },
  /**
   * The kernel's wall (D111, D137): what a page reaches, after a run in a real frame: a
   * connection, a model, the host a site's feature gets, the API of each feature of the core's
   * table, what a region's view is given (D140), the features an item view reaches (D152), and
   * what a site's handler of a run's request for a line is given (D97). `tests/wall.spec.ts` walks them through every property and getter;
   * `close()` ends them.
   */
  async wall(id: string, code: string) {
    configure({ base: "/" });
    const why: Why = {
      by: "host",
      document: { provenance: "page", since: 0, text: code },
    };
    const conn = await open(id, { uri: (m) => `playground:///wall/main${m.extensions[0] ?? ""}` });
    await conn.start("run", why);
    conn.sync(
      {
        method: "textDocument/didOpen",
        params: { textDocument: { uri: conn.uri, languageId: id, version: 1, text: code } },
      },
      why,
    );
    const produced = await conn.call(
      METHOD.produce,
      { output: "run", textDocument: { uri: conn.uri }, trigger: "run" },
      { why },
    );
    const pg = createPlayground({ language: id, code });
    let host: unknown;
    (pg as unknown as Model).use({ name: "acme.wall", install: (given) => (host = given) });
    const ran = await pg.run("run");
    const region = regionContext(pg, () => createTranslator("en"));
    const roots: Record<string, unknown> = { connection: conn, model: pg, host, region };
    for (const row of FEATURES) roots[`feature(${row.name})`] = await pg.feature(row.name);
    // What an item view's `ctx.feature` gives (D152): each installed API that is frozen, a site's too.
    (pg as unknown as Model).use({ name: "acme.open", install: () => ({ open: true }) });
    (pg as unknown as Model).use({
      name: "acme.frozen",
      install: () => Object.freeze({ frozen: true }),
    });
    const viewed = Object.fromEntries(
      [...FEATURES.map((row) => row.name), "acme.open", "acme.frozen"].map((name) => [
        name,
        frozenFeature(pg, name),
      ]),
    );
    // An array: a feature's name is no key of the walk's (`autorun` is a kernel's).
    roots["item(feature)"] = Object.values(viewed);
    // A site's feature that answers a running program's request for a line (D97): what its handler is given.
    const asker = createModel({ language: "degrade", code: "Name?" });
    let given: object | undefined;
    asker.use({
      name: "acme.ask",
      install: (host) => {
        host.run.serve(METHOD.input, (_params, context) => {
          given = context;
          return { eof: true as const };
        });
      },
    });
    const asked = await asker.run("run");
    roots["serve(input)"] = given;
    return {
      roots,
      produced: produced.status,
      ran: ran.outputs["run"]?.status,
      asked: asked.outputs["run"]?.status,
      viewed: Object.entries(viewed)
        .filter(([, api]) => api !== undefined)
        .map(([name, api]) => [name, Object.isFrozen(api)]),
      context: given && {
        keys: Reflect.ownKeys(given).map(String).sort(),
        frozen: Object.isFrozen(given),
      },
      close() {
        conn.close();
        pg.dispose();
        asker.dispose();
      },
    };
  },
  /**
   * Renderer frames whose tokens come from readers that misbehave (D140), one each in a
   * `<div id="tok-<reader>">`, drawn one after the other. Gives the length of the list of names
   * each reader that counts was given.
   */
  async tokenFrames() {
    configure({ base: "/" });
    const seen: Record<string, number> = {};
    const readers: Record<string, (names: readonly string[]) => Readonly<Record<string, string>>> =
      {
        pushes: (names) => {
          seen["pushes"] = names.length;
          (names as string[]).push("--pg-evil");
          return { "--pg-accent": "rgb(9, 9, 9)" };
        },
        inherited: () => Object.create({ "--pg-accent": "rgb(9, 9, 9)" }),
        number: () => ({ "--pg-accent": 7, "--pg-fg": "rgb(1, 1, 1)" }) as never,
        throws: () => {
          throw new Error("no tokens");
        },
        own: (names) => {
          seen["own"] = names.length;
          return { "--pg-accent": "rgb(1, 2, 3)" };
        },
      };
    for (const [name, read] of Object.entries(readers)) {
      const container = document.createElement("div");
      container.id = `tok-${name}`;
      document.body.append(container);
      await new Promise<void>((asked) => {
        drawInFrame({
          container,
          catalog: catalog("/"),
          renderer: {
            module: "built-in",
            page: () => ({
              html: "<b>bold</b>",
              scheme: "light",
              lang: "en",
              dir: "ltr",
              paused: false,
            }),
          },
          tokens: (names) => {
            try {
              return read(names);
            } finally {
              asked();
            }
          },
        });
      });
    }
    return seen;
  },
  browserStorage,
  text: (id: string) => editors.get(id)?.text(),
  trace: () => [...trace],
  focused: () => {
    const host = document.activeElement;
    return `${host?.tagName}#${host?.id} > ${host?.shadowRoot?.activeElement?.className ?? "-"}`;
  },
  state: (id: string) => get(id).engine.state,
  frames: () => document.querySelectorAll("iframe").length,
  /** Opens a frame at `url`, expected to carry the policy of `policy`, and says how it went, and how long it took. */
  async frameAt(url: string, policy: FrameKind = "wasm", network: string[] = []) {
    const start = performance.now();
    const outcome = await openFrame(new URL(url, location.href).href, {
      policy,
      extra: connectSrc(network),
    }).then(
      () => "opened",
      (e: unknown) =>
        e instanceof Error ? `${(e as { code?: string }).code ?? e.name}: ${e.message}` : String(e),
    );
    return { outcome, ms: Math.round(performance.now() - start) };
  },
};

declare global {
  interface Window {
    harness: typeof harness;
  }
}
window.harness = harness;
document.documentElement.dataset["ready"] = "true";
