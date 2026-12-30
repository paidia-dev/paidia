import { randomBytes } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import * as shape from "../core/queries/shape.ts";
import type { Infer } from "../protocol/schema.ts";
import { snippetFinding } from "./checks/snippets.ts";
import {
  checkPackage,
  hoverText,
  type KitOptions,
  type kitOptions,
  type RemoteOptions,
  report,
} from "./kit.ts";
import { startPackage } from "./language.ts";

const fixture = join(import.meta.dirname, "fixtures", "echo");

/** A copy of the echo package, changed by `edit` and with `files` in it, assembled; `second`, a `second.js` made from its `server.js`. */
async function echo(
  edit: (server: string, source: ManifestSource) => string = (s) => s,
  second?: (server: string) => string,
  files: Record<string, string> = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "kit-"));
  await cp(fixture, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  const original = await readFile(join(dir, "server.js"), "utf8");
  if (second) await writeFile(join(dir, "second.js"), second(original));
  const server = edit(original, source);
  await writeFile(join(dir, "server.js"), server);
  for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text);
  await assemble(dir, source);
  return dir;
}

const options = {
  diagnostic: { text: "fine\n!wrong" },
  invalid: { text: "fine\n!wrong" },
  hover: { text: "abc", line: 0, character: 1, contains: "3 characters" },
  completion: { text: "", line: 0, character: 0, label: "shout" },
  documentContext: {
    text: "include lib/a.echo",
    files: [{ name: "lib/a.echo", text: "fine" }],
    setup: "hidden",
  },
  patienceMs: 5000,
};

const features = {
  inlayHints: { text: "the keys\nother", contains: ": 8" },
  signatureHelp: { text: "echo(", line: 0, character: 5, contains: "echo(text)" },
  definition: { text: "a\nb", line: 1, character: 0, target: { line: 0, character: 0 } },
  wordCompletion: { text: "echo-ba", line: 0, character: 7, label: "echo-back" },
};

/** A copy of the test package with one worker per role, assembled; `throwing`: at which method each file throws. */
async function roles(throwing: Record<string, string> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "kit-"));
  await cp(join(import.meta.dirname, "..", "..", "tests", "packages", "roles"), dir, {
    recursive: true,
  });
  for (const [file, method] of Object.entries(throwing)) {
    const worker = await readFile(join(dir, file), "utf8");
    const thrown = `$&\n  if (m.method === "${method}") throw new Error("${file} at ${method}");`;
    await writeFile(join(dir, file), worker.replace("var m = JSON.parse(event.data);", thrown));
  }
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await assemble(dir, source);
  return dir;
}

describe("the kit's options", () => {
  it("are checked by a schema of every key KitOptions names, and no other", () => {
    type Checked = Infer<typeof kitOptions>;
    // A key added to one side alone fails here; the remote's functions are checked as functions.
    expectTypeOf<keyof Checked>().toEqualTypeOf<keyof KitOptions>();
    expectTypeOf<keyof NonNullable<Checked["remote"]>>().toEqualTypeOf<keyof RemoteOptions>();
    type Probes<T> = Omit<T, "remote" | "input">;
    expectTypeOf<Probes<Checked>>().toEqualTypeOf<Probes<KitOptions>>();
    // The schema's list is mutable, the option's read-only: the same lines.
    expectTypeOf<NonNullable<Checked["input"]>[number]>().toEqualTypeOf<
      NonNullable<KitOptions["input"]>[number]
    >();
  });

  it("are refused with a TypeError naming an unknown key or a value of the wrong shape", async () => {
    const dir = "/nonexistent";
    // A misspelt probe would otherwise go unchecked, and the check pass.
    await expect(checkPackage(dir, { hovr: { text: "a" } } as never)).rejects.toThrow(
      /^checkPackage: the options: hovr: unexpected key/,
    );
    await expect(
      checkPackage(dir, { hover: { text: "a", line: "0", character: 1, contains: "x" } } as never),
    ).rejects.toThrow(/hover\.line: expected a finite number/);
    await expect(checkPackage(dir, { input: "one line" } as never)).rejects.toThrow(TypeError);
    await expect(
      checkPackage(dir, { remote: { url: "ws://127.0.0.1:1/", ticket: "t" } } as never),
    ).rejects.toThrow(/remote\.ticket: expected a function/);
  });
});

describe.concurrent("the conformance kit", () => {
  it("starts the outputs worker alone and checks Run (outputs alone, D113)", async () => {
    const findings = await checkPackage(await roles(), { patienceMs: 5000 });
    expect(report(findings)).not.toContain("FAIL");
    const alone = findings.filter((f) => f.check.includes("outputs alone"));
    expect(alone.map((f) => f.check)).toEqual([
      expect.stringMatching(/outputs alone: Run on hello/),
    ]);
  });

  // Its patience is longer than the test may take.
  it("fails what a worker that ended would answer, and checks the other on", async () => {
    const dir = await roles({ "lsp.js": "textDocument/hover", "outputs.js": "shutdown" });
    const hover = { text: "abc", line: 0, character: 1, contains: "3 characters" };
    const findings = await checkPackage(dir, { hover, patienceMs: 120_000 });
    const failed = findings.filter((f) => !f.ok).map((f) => [f.check, f.message]);
    const label = "outputs:js+server:js";
    expect(failed).toEqual([
      [`${label}: hover`, "Error: worker server: lsp.js at textDocument/hover"],
      [`${label}: worker outputs`, "outputs.js at shutdown"],
      [`${label}: worker server`, "lsp.js at textDocument/hover"],
      [`${label}: outputs alone: worker outputs`, "outputs.js at shutdown"],
      [`${label}: runs together`, "worker outputs: outputs.js at shutdown"],
      [`${label}: session hover`, "Error: worker server: lsp.js at textDocument/hover"],
      [`${label}: session worker server`, "lsp.js at textDocument/hover"],
    ]);
    const passed = findings.filter((f) => f.ok).map((f) => f.check);
    for (const check of ["run on hello", "Run on hello", "cancel"])
      expect(passed).toContain(`${label}: ${check}`);
  });

  it("fails a worker that ends as a document opens or closes, and nothing of the language server", async () => {
    const label = "outputs:js+server:js";
    const { diagnostic, hover } = options;
    const [opens, closes] = await Promise.all(
      ["textDocument/didOpen", "textDocument/didClose"].map(async (method) =>
        checkPackage(await roles({ "outputs.js": method }), {
          diagnostic,
          hover,
          patienceMs: 120_000,
        }),
      ),
    );
    const passed = opens?.filter((f) => f.ok).map((f) => f.check);
    for (const check of ["diagnostics", "hover", "session hover"])
      expect(passed).toContain(`${label}: ${check}`);
    // Of the kit's checks, runs at the same time alone close a document.
    expect(closes?.filter((f) => !f.ok)).toEqual([
      {
        check: `${label}: runs together`,
        ok: false,
        message: "worker outputs: outputs.js at textDocument/didClose",
      },
    ]);
  });

  it("passes a package written by hand, without a library, and checks each thing it declares", async () => {
    // It closes itself once it is asked to shut down, which is no fault.
    const dir = await echo((s) => s.replace('if (m.method === "shutdown") return', "$& close(),"));
    const findings = await checkPackage(dir, { ...options, ...features });
    expect(report(findings)).not.toContain("FAIL");
    const checks = findings.map((f) => f.check);
    // One worker serves both roles: there is no other to leave out.
    expect(checks.filter((check) => check.includes("outputs alone"))).toEqual([]);
    for (const name of [
      "server:js: run on world",
      // The same features answered through the host's session, which initialized its own worker.
      "server:js: session initialize",
      "server:js: session diagnostics",
      "server:js: session hover",
      "server:js: session completion",
      "server:js: inlay hints",
      "server:js: signature help",
      "server:js: definition",
      "server:js: word completion",
      "server:js: lines on an invalid document",
      // The additions of D84.
      "server:js: run takes stdin and argv",
      "server:js: run option mode=as-is",
      "server:js: run option mode=upper",
      "server:js: run with files",
      "server:js: run on a text sent with the run",
      "server:js: graph follows the cursor (start)",
      "server:js: graph follows the cursor (end)",
      "server:js: session runs in a session",
      "server:js: session runs again in it",
      "server:js: session runs in another session",
      "server:js: session runs in a session named constructor",
      "server:js: session forgets a session",
      "server:js: session runs again after the reset",
      "l10n de",
    ])
      expect(checks).toContain(name);
  });

  it("waits for diagnostics that come late, as a server under load gives them", async () => {
    // The session settles one second after the text; a server slower than that is not silent.
    const dir = await echo((s) =>
      s.replace(
        "function diagnostics(uri) {",
        "function diagnostics(uri) {\n  setTimeout(function () { diagnosticsNow(uri); }, 1500);\n}\nfunction diagnosticsNow(uri) {",
      ),
    );
    const findings = await checkPackage(dir, options);
    expect(report(findings)).not.toContain("FAIL");
    expect(findings.map((f) => f.check)).toContain("server:js: session diagnostics");
  });

  it("reports a completion's place that never closes, and doubts one in plain text (D207)", async () => {
    const items = `{ label: "shout" }, { label: "a", insertText: "a(\${1:b", insertTextFormat: 2 }`;
    const dir = await echo((s) => s.replace('{ label: "shout" }', items));
    expect(await checkPackage(dir, { completion: options.completion })).toContainEqual({
      check: "server:js: session snippets",
      ok: false,
      message: `the snippet of "a" never closes its "\${1:"`,
    });
    const found = (insertText: string) =>
      snippetFinding(shape.completion([{ label: "a", insertText }]).items);
    expect(found(`a(\${1:b})`)).toMatchObject({
      ok: true,
      message: expect.stringMatching(/^warning: "a" puts in "\$\{1:b\}" as it is written/),
    });
    // A shell's own.
    expect(found(`a \${x:-y} $1`)).toBeUndefined();
  });

  it("fails a package that names other features to the session than to the kit's client", async () => {
    // The kit's client names its host features, an empty list included; the session names none.
    const dir = await echo((s) =>
      s.replace(
        "playground: { version: 1 }",
        'playground: { version: 1, features: m.params.capabilities.experimental.playground.features ? [] : ["steps"] }',
      ),
    );
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: session initialize: names steps to the session but none to the kit's client/,
    );
  });

  it("tells a server the files beside the code: no error where it uses one, once it is there (D179)", async () => {
    const check = "server:js: document context";
    const of = async (dir: string, given: KitOptions = options) =>
      (await checkPackage(dir, given)).find((f) => f.check === check);
    expect(await of(await echo())).toEqual({ check, ok: true });
    // Servers that do not read the files, read them once, keep one that went, wait
    // for another text, or take a hidden line for the reader's.
    const keeps = "contexts[m.params.textDocument.uri] = m.params;";
    const before = "contexts[m.params.textDocument.uri]";
    const change = 'if (m.method === "textDocument/didChange") {';
    const same = "documents[m.params.textDocument.uri] === m.params.contentChanges[0].text";
    for (const [was, faulty, message] of [
      [keeps, "", /^with the files: line 2: no file lib\/a\.echo$/],
      [keeps, `${before} = ${before} || m.params;`, /^with the files: line 2: no file/],
      [
        keeps,
        `if (${before}) m.params.files = ${before}.files.concat(m.params.files); ${keeps}`,
        /^with the files: line 2: conformance\/other\.echo: a bang$/,
      ],
      [change, `${change} if (${same}) return;`, /^with the files: .*no diagnostics published/],
      ["context.firstLine", "0", /^before the files are there: one in a hidden line: .*line 1: /],
    ] as const)
      expect(await of(await echo((s) => s.replace(was, faulty))), faulty).toEqual({
        ...{ check, ok: false },
        message: expect.stringMatching(message),
      });
    // One that reads what the outputs are set to is told it with each text (D265).
    const reads = await echo((s, source) => {
      source.readsSettings = true;
      return s.replace(keeps, `if (m.params.settings?.run?.options?.mode === "as-is") ${keeps}`);
    });
    expect(await of(reads)).toEqual({ check, ok: true });
    // The files that it is given are named as a page's are.
    for (const [names, message] of [
      [["lib/a.echo", "./lib/a.echo"], /are the same file/],
      [["lib/"], /not a relative path of a file/],
    ] as const) {
      const files = names.map((name) => ({ name, text: "fine" }));
      const documentContext = { ...options.documentContext, files };
      await expect(of(await echo(), { ...options, documentContext })).rejects.toThrow(message);
    }
    // No code to check it with is said.
    const { documentContext: _, ...bare } = options;
    const said = (message: RegExp) => ({ ok: true, message: expect.stringMatching(message) });
    expect(await of(await echo(), bare)).toMatchObject(said(/^not proved: .*`documentContext`/));
    // A package that does not say that it reads files: it works on one, unless its checks say more.
    const one = await echo((s, source) => {
      delete source.readsFiles;
      source.examples.pop();
      return s;
    });
    expect(await of(one, bare)).toMatchObject(said(/^skipped: the language works on one file/));
    expect(await of(one)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/say `readsFiles: true`$/),
    });
  });

  it("asks a package that reads files for an example with one, and the other way round (D237)", async () => {
    const dir = await echo((s, source) => {
      source.examples.pop();
      return s;
    });
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL files beside the code: the manifest says `readsFiles`, and no example has `files`/,
    );
    await expect(
      echo((s, source) => {
        delete source.readsFiles;
        return s;
      }),
    ).rejects.toThrow(/example a file beside has files beside its code: say `readsFiles: true`/);
  });

  it("gives an example its files, with its document (D179)", async () => {
    const dir = await echo((s, source) => {
      Object.assign(source.examples[0] as object, {
        files: [{ path: "a.echo", source: "data/greeting.txt" }],
      });
      return s;
    });
    await writeFile(join(dir, "examples", "world.out"), "hello, world\n\n[file a.echo: 7]");
    expect(report(await checkPackage(dir, options))).toContain("ok   server:js: Run on world");
  });

  it("gives a worker its lazy file when it fetches it, and nothing of it before (D189)", async () => {
    const dir = await echo(undefined, undefined, { "examples/world.echo": "world\nfarewell\n" });
    await writeFile(join(dir, "examples", "world.out"), "hello, world\nfarewell\ngoodbye\n");
    const text = report(await checkPackage(dir, options));
    expect(text).not.toContain("FAIL");
    expect(text).toMatch(/ok {3}files: variant 0: \d+ kB at the start, lazy files of 1 kB/);
    // A worker that takes it for one of the files that are there.
    const early = await echo((s) => `importScripts("data/farewell.txt");\n${s}`);
    expect(report(await checkPackage(early, options))).toMatch(
      /FAIL server:js: start: .*data\/farewell\.txt is a lazy file, which is there once `fetch/s,
    );
  });

  it("lists the page's item kinds, so a worker sends what a page would get", async () => {
    // A worker that runs only for a host that draws goals, as one that sends them would.
    const dir = await echo((s) =>
      s
        .replace(
          'if (m.method === "initialize")',
          'if (m.method === "initialize" && (listed = m.params.capabilities.experimental.playground.kinds))',
        )
        .replace(
          'result: { status: "ok", items: [{ kind: "text/x-ansi"',
          'result: { status: listed.indexOf("application/vnd.playground.goals+json") >= 0 ? "ok" : "error", items: [{ kind: "text/x-ansi"',
        )
        .replace(/^/, "var listed = [];\n"),
    );
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
  });

  it("checks a change output on a document it cannot be produced from", async () => {
    // A table of the broken text, with status ok, is what a host must not get.
    const dir = await echo((s) =>
      s.replace("if (bang >= 0)", 'if (bang >= 0 && m.params.trigger === "never")'),
    );
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: lines on an invalid document: answered ok/,
    );
    // An error with no reason is as little use.
    const silent = await echo((s) => s.replace('status: "error", items:', 'status: "error", why:'));
    expect(report(await checkPackage(silent, options))).toMatch(
      /FAIL server:js: lines on an invalid document: answered error with 0 items/,
    );
  });

  it("fails a grammar that differs from its manifest's sha256 (D51)", async () => {
    const dir = await echo();
    const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as {
      grammar: { path: string };
    };
    const path = join(dir, manifest.grammar.path);
    await writeFile(path, (await readFile(path, "utf8")).replace("echo", "ecHo"));
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL file echo\.tmLanguage\.json: its sha256 differs from the manifest's/,
    );
  });

  it("fails a worker that reaches for the network", async () => {
    const dir = await echo((s) => `fetch("https://example.org/").catch(function () {});\n${s}`);
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: no requests: tried https:\/\/example.org\//,
    );
  });

  it("stops a program that has no end, and runs another after it (D186)", async () => {
    // `endless` prints until it is stopped; then the worker answers, or not, and runs on, or not.
    const stops = async (mode: string, text: string) => {
      const dir = await echo((server) =>
        server
          .replace(
            "  if (m.id === undefined) return;",
            `  if (m.method === "$/cancelRequest" && timer && mode !== "deaf") {
    clearInterval(timer);
    broken = mode === "broken";
    send({ jsonrpc: "2.0", id: m.params.id, error: { code: -32800, message: "stopped" } });
  }
  if (m.id === undefined || (broken && m.method === "playground/produce")) return;`,
          )
          .replace(
            'if (m.params.output === "run") {',
            `if (m.params.output === "run") {
      if (text === "endless")
        return (timer = setInterval(function () {
          send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: [{ kind: "text/plain", data: "x" }] } });
        }, 5));`,
          )
          .replace(
            'if (m.params.output === "run") {',
            `if (m.params.output === "run") {
      if (text === "break") throw new Error("broken off");
      if (text === "fast") {
        // As a program that prints without a pause: it reads no cancel, and meets the bound.
        for (var i = 0; i < 100; i++)
          send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: [{ kind: "text/plain", data: "x" }] } });
        return send({ jsonrpc: "2.0", id: m.id, error: { code: -32010, message: "too much" } });
      }`,
          )
          .concat(`\nvar timer, broken = false, mode = ${JSON.stringify(mode)};`),
      );
      const findings = await checkPackage(dir, { patienceMs: 2000, endless: { text } });
      const { ok, message } = findings.find((f) => f.check === "server:js: endless") ?? {};
      return [ok, message];
    };
    expect(
      await Promise.all([
        stops("heeds", "endless"),
        stops("deaf", "endless"),
        stops("broken", "endless"),
        stops("heeds", "fast"),
        stops("heeds", "world"),
        stops("heeds", "break"),
      ]),
    ).toEqual([
      [true, undefined],
      [true, expect.stringContaining("the host restarts this worker")],
      [false, expect.stringMatching(/^the run after the stopped one: .*2000 ms/)],
      [true, undefined],
      [false, "the program ended by itself"],
      [false, "the program ended by itself: Error: worker server: broken off"],
    ]);
  });

  it("fails a package whose checker breaks, though it says so in a diagnostic (D215)", async () => {
    const dir = await echo((s) => s.replace("severity: 1", 'severity: 1, code: "checker-failed"'));
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: messages: .*the check of a document: /,
    );
  });

  it("names the command that writes an expected file which is not there, and checks the rest", async () => {
    const dir = await echo();
    await rm(join(dir, "examples", "world.out"));
    const findings = await checkPackage(dir, options);
    expect(findings.filter((f) => !f.ok)).toEqual([
      {
        check: "expected files",
        ok: false,
        message: `missing: examples/world.out; \`paidia check ${dir} --update <examples-dir>\` writes what the examples print`,
      },
    ]);
    expect(findings.map((f) => f.check)).toContain("server:js: Run on world");
  });

  it("fails an undeclared kind, and an output of the manifest that no worker makes", async () => {
    const dir = await echo((s, source) => {
      const { title: _, ...lines } = source.outputs[1] as ManifestSource["outputs"][number];
      source.outputs.push({ ...lines, id: "more", title: "More" });
      return s
        .replace(
          'if (m.params.output === "run") {',
          'if (m.params.output === "more") return send({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "no output more" } });\n$&',
        )
        .replace('kind: "text/plain", data: greeting', 'kind: "image/svg+xml", data: greeting');
    });
    const text = report(await checkPackage(dir, options));
    expect(text).toMatch(/FAIL server:js: more on world: .*no output more/);
    expect(text).toMatch(/FAIL server:js: run on world: .*image\/svg\+xml/);
  });

  it("fails an image that names an address beside its file, which a host ignores (D168)", async () => {
    const image = { base64: "iVBORw0KGgoA", alt: "", src: "https://example.org/a.png" };
    const dir = await echo((s, source) => {
      source.outputs[0]?.kinds.push("image/png");
      return s
        .replace('"text/x-ansi"]', '"text/x-ansi", "image/png"]')
        .replace(
          'kind: "text/plain", data: greeting',
          `kind: "image/png", data: ${JSON.stringify(image)}`,
        );
    });
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: run on world: .*image\/png has "src": a host fetches no image/,
    );
  });

  it("fails a file whose name a host would clean, and a formula it would refuse (D194)", async () => {
    const file = { name: "out/world.txt", base64: "" };
    const dir = await echo((s) =>
      s.replace(
        'kind: "text/plain", data: greeting',
        `kind: "application/vnd.playground.file+json", data: ${JSON.stringify(file)}`,
      ),
    );
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: run on world: .*file\+json has the name "out\/world\.txt": a host saves it as "world\.txt"/,
    );
    const formula = { mathml: "<math><mi>x</mi><maction/></math>", alt: "x" };
    const refused = await echo((s) =>
      s.replace(
        'kind: "text/plain", data: greeting',
        `kind: "application/mathml+xml", data: ${JSON.stringify(formula)}`,
      ),
    );
    expect(report(await checkPackage(refused, options))).toMatch(
      /FAIL server:js: run on world: .*mathml\+xml is drawn as its words, not as a formula: <maction> is not taken/,
    );
    const steps = [
      { items: [{ kind: "text/plain", data: "a" }] },
      { items: [{ kind: "application/mathml+xml", data: formula }] },
    ];
    const inStep = await echo((s) =>
      s.replace(
        'kind: "text/plain", data: greeting',
        `kind: "application/vnd.playground.trace+json", data: ${JSON.stringify({ steps })}`,
      ),
    );
    expect(report(await checkPackage(inStep, options))).toMatch(
      /FAIL server:js: run on world: .*trace\+json has in step 2, item 1 \(kind application\/mathml\+xml\) an item that is drawn as its words/,
    );
  });

  it("fails a sound that a page cannot play, and a cue that nobody hears (D258)", async () => {
    // Four samples at a rate of 8000 a second, or of 4000.
    const wav = (rate: string) =>
      `UklGRiwAAABXQVZFZm10IBAAAAABAAEA${rate}ACABAAZGF0YQgAAAAAAAAAAAAAAA==`;
    const played = async (data: object) =>
      report(
        await checkPackage(
          await echo((s) =>
            s.replace(
              'kind: "text/plain", data: greeting',
              `kind: "audio/wav", data: ${JSON.stringify({ alt: "Silence", ...data })}`,
            ),
          ),
          options,
        ),
      );
    expect(await played({ base64: wav("oA8AAEAfAA") })).toMatch(
      /FAIL server:js: run on world: .*wav is shown as its words, and cannot be played: it is of 4000 samples/,
    );
    const cues = [{ startMs: 0 }, { startMs: 2 }];
    expect(await played({ base64: wav("QB8AAIA+AA"), cues })).toMatch(
      /FAIL server:js: run on world: .*wav lasts 1 ms, and cue 2 begins after that/,
    );
  });

  it("fails an area that lies nowhere in its picture, or has no name (D268)", async () => {
    const drawn = async (svg: string, box: number[], other = box, label = "a") => {
      const ranges = [{ start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }];
      const areas = [
        { box, ranges, label: "a" },
        { box: other, ranges, label },
      ];
      const item = { data: svg, areas };
      const dir = await echo((s) =>
        s.replace(
          'kind: "text/plain", data: greeting',
          `kind: "image/svg+xml", ...${JSON.stringify(item)}`,
        ),
      );
      return report(await checkPackage(dir, options));
    };
    expect(await drawn('<svg viewBox="-9 0 20 10"/>', [-9, 0, 5, 5], [0, 11, 5, 5])).toMatch(
      /FAIL server:js: run on world: .*svg\+xml has an area that nobody sees: area 2, 0 11 5 5, in a picture of -9 0 20 10/,
    );
    const moved = '<svg width="9" height="9" viewBox="0 0 20 10" preserveAspectRatio="none"/>';
    for (const svg of ["<svg/>", moved])
      expect(await drawn(svg, [0, 0, 5, 5])).toMatch(
        /svg\+xml has areas, and a page cannot place them/,
      );
    expect(await drawn('<svg viewBox="0 0 9 9"/>', [0, 0, 5, 5], [0, 0, 5, 5], " \u200e")).toMatch(
      /svg\+xml has an area that a screen reader cannot name: area 2/,
    );
  });

  it("fails a canvas with no words, and one with no image to show in its place (D203)", async () => {
    const kind = "application/vnd.playground.canvas+json";
    const drawn = async (alt: string, ...kinds: string[]) => {
      const dir = await echo((s, source) => {
        const [run] = source.outputs;
        run?.kinds.splice(run.kinds.indexOf("image/png"), 1, ...kinds);
        return s
          .replace('"image/png"', kinds.map((k) => JSON.stringify(k)).join(", "))
          .replace(
            'kind: "text/plain", data: greeting',
            `kind: "${kind}", data: ${JSON.stringify({ width: 9, height: 9, alt })}`,
          );
      });
      return report(await checkPackage(dir, options));
    };
    expect(await drawn("", kind, "image/png")).toMatch(
      /FAIL server:js: messages: an item: data\.alt: shorter/,
    );
    expect(await drawn("A clock", kind)).toMatch(
      /FAIL server:js: run on world: .*a canvas, and run does not declare image\/png/,
    );
  });

  it("fails an item whose buttons nobody can press, for it has no id", async () => {
    const dir = await echo((s) => s.replace('id: "shout", ', ""));
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: rich on world: .*echo\.shout\+json has buttons \(`actions`\) and no `id`/,
    );
  });

  it("fails a file changed after assembly, and an entry that throws", async () => {
    const dir = await echo((s) => `throw new Error("no luck");\n${s}`);
    await writeFile(join(dir, "data", "greeting.txt"), "changed");
    const text = report(await checkPackage(dir, options));
    expect(text).toContain("FAIL file data/greeting.txt");
    expect(text).toMatch(/FAIL server:js: start: [\s\S]*no luck/);
  });

  it("checks a file in parts: each part, and the parts joined", { timeout: 120_000 }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "kit-"));
    await cp(fixture, dir, { recursive: true });
    await writeFile(join(dir, "big.wasm"), new Uint8Array(26 * 1024 * 1024));
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    for (const v of source.workers[0]?.variants ?? []) v.files.push("big.wasm");
    await assemble(dir, source);
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
    await writeFile(join(dir, "big.wasm.part1"), "changed");
    expect(report(await checkPackage(dir, options))).toContain("FAIL file big.wasm.part1");
  });

  describe("an encoded file", () => {
    const SHORT = "pad ".repeat(500);
    /** The echo package whose worker reads `data/pad.bin`, stored encoded, before it starts. */
    async function withPad(pad = SHORT, runs: { runtime?: "wasm"; policy?: "wasm" } = {}) {
      const dir = await mkdtemp(join(tmpdir(), "kit-"));
      await cp(fixture, dir, { recursive: true });
      await writeFile(join(dir, "data", "pad.bin"), pad);
      const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
      for (const v of source.workers[0]?.variants ?? []) {
        v.files.push("data/pad.bin");
        Object.assign(v, runs);
      }
      const server = (await readFile(join(dir, "server.js"), "utf8")).replace(
        'var started = fetch("data/greeting.txt").then(function (r) {\n  return r.text();\n});',
        `var started = fetch("data/pad.bin")
  .then(function (r) { return r.text(); })
  .then(function (t) {
    if (t !== ${JSON.stringify(pad)}) throw new Error("pad.bin is not decoded");
    return fetch("data/greeting.txt");
  })
  .then(function (r) { return r.text(); });`,
      );
      await writeFile(join(dir, "server.js"), server);
      await assemble(dir, source);
      return dir;
    }

    it("passes, and the worker reads it decoded, for the kit and for `startPackage`", async () => {
      // The same twice, further apart than gzip looks back: `assemble` takes brotli, for a variant that runs WebAssembly.
      const noise = randomBytes(600_000).toString("hex");
      for (const [encoding, pad, runs] of [
        ["gzip", SHORT, {}],
        ["brotli", noise + noise, { runtime: "wasm", policy: "wasm" }],
      ] as const) {
        const dir = await withPad(pad, runs);
        const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
        const file = { path: "data/pad.bin", encoding, decoded: pad.length };
        expect(manifest.workers[0].variants[0].files.at(-1)).toMatchObject(file);
        expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
        const pkg = await startPackage(dir);
        await pkg.close();
      }
    });

    it.each([
      [1, /it decodes to 2000 bytes, the manifest lists 2001/],
      // Unpacked no further than that.
      [-1, /it decodes to more than 1999 bytes, which the manifest lists/],
    ])("fails when the manifest lists another decoded size (%i)", async (more, why) => {
      const dir = await withPad();
      const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
      manifest.workers[0].variants[0].files.at(-1).decoded = SHORT.length + more;
      await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
      expect(report(await checkPackage(dir, options))).toMatch(why);
    });

    it("fails when a stored byte is changed", async () => {
      const dir = await withPad();
      const bytes = await readFile(join(dir, "data", "pad.bin"));
      bytes[12] = (bytes[12] ?? 0) ^ 1;
      await writeFile(join(dir, "data", "pad.bin"), bytes);
      expect(report(await checkPackage(dir, options))).toContain("FAIL file data/pad.bin");
    });
  });

  it("expects the status an example declares, ok by default, whatever `expected` says of what is printed", async () => {
    const expecting = (expects: object) =>
      echo((s, source) => {
        const { name, path } = source.examples[0] as { name: string; path: string };
        source.examples[0] = { name, path, ...expects } as never;
        return s;
      }).then(async (dir) => {
        await writeFile(join(dir, "examples", "world.lines"), "line\nworld\n\n");
        return report(await checkPackage(dir, options));
      });
    const expected = { lines: "examples/world.lines" };
    const wrong = /FAIL server:js: Run on world: statuses run: ok, expected error/;
    const all = "examples/world.out";
    for (const given of [{ expected: all }, { expected }, {}])
      expect(await expecting({ ...given, status: "error" })).toMatch(wrong);
    expect(await expecting({ expected, status: "ok" })).not.toContain("FAIL");
    // For one output of Run otherwise than for the rest.
    expect(await expecting({ fails: ["run"] })).toMatch(
      /FAIL server:js: Run on world: statuses run: ok, expected run: error/,
    );
    expect(await expecting({ fails: ["lines"] })).toMatch(
      /FAIL example world: its `fails` names lines, which is no output of Run/,
    );
  });

  it("runs an example with the input and the arguments it brings, for the outputs that take them", async () => {
    // The echo worker prints the input and the arguments after the text.
    const dir = await echo(
      (s, source) => {
        Object.assign(source.examples[0] as object, {
          stdin: "examples/world.in",
          argv: ["one", "two"],
        });
        return s;
      },
      undefined,
      { "examples/world.in": "typed\n" },
    );
    await writeFile(join(dir, "examples", "world.out"), "hello, world\ntyped\none two");
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
    // An input nothing takes would never be seen.
    const nobody = await echo((server, source) => {
      Object.assign(source.examples[0] as object, { argv: ["one"] });
      for (const o of source.outputs) if (o.takes) o.takes = ["stdin"];
      return server;
    });
    expect(report(await checkPackage(nobody, options))).toContain(
      "FAIL example world: it brings argv, which no output takes",
    );
  });

  it("compares the text of every output Run produces, in order, with the expected text (D56)", async () => {
    const again = (expected: string) =>
      echo((server, source) => {
        const output = {
          id: "again",
          title: "Again",
          triggers: ["run"],
          kinds: ["text/plain"],
        } as never;
        source.outputs.unshift(output);
        source.examples.splice(1, 1, {
          ...(source.examples[1] as ManifestSource["examples"][number]),
          expected: { run: "examples/beside.out" },
        });
        return server
          .replace("var OUTPUTS = [", `var OUTPUTS = [${JSON.stringify(output)}, `)
          .replace(
            'if (m.params.output === "run")',
            'if (m.params.output === "again") return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: [{ kind: "text/plain", data: "again\\n" }] } });\n    if (m.params.output === "run")',
          );
      }).then(async (dir) => {
        await writeFile(join(dir, "examples", "world.out"), expected);
        return report(await checkPackage(dir, options));
      });
    expect(await again("again\nhello, world\n")).not.toContain("FAIL");
    expect(await again("hello, world\n")).toMatch(/FAIL server:js: Run on world: printed/);
  });

  it("takes a document's diagnostics once the worker checked it, not its first empty list (D162)", async () => {
    // A worker that checks in two parts: the first part's empty list, then the whole one.
    const incremental = (declared: boolean) =>
      echo((server, source) => {
        const [variant] = (source.workers[0] as ManifestSource["workers"][number]).variants;
        if (declared) (variant as { features?: string[] }).features = ["checking"];
        return server.replace(
          "function diagnostics(uri) {",
          `function checking(uri, ranges) {
  send({ jsonrpc: "2.0", method: "playground/checking", params: { textDocument: { uri: uri }, ranges: ranges } });
}
function diagnostics(uri) {
  checking(uri, [{ start: { line: 0, character: 0 }, end: { line: 1, character: 0 } }]);
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: [] } });
  setTimeout(function () { whole(uri); checking(uri, []); }, 20);
}
function whole(uri) {`,
        );
      });
    const declared = report(await checkPackage(await incremental(true), options));
    expect(declared).toContain("ok   server:js: diagnostics");
    expect(declared).not.toContain("FAIL");
    // Undeclared, the first list counts, as before: the empty one.
    expect(report(await checkPackage(await incremental(false), options))).toContain(
      "FAIL server:js: diagnostics: none for an erroneous document",
    );
  });

  it("runs every variant and holds each to the first: the same language, the same results (D162)", async () => {
    // A second variant of the echo worker, of another version, which greets otherwise; its runtime
    // is the first's. The example has no expected text: only the first variant says what is right.
    const dir = await echo(
      (server, source) => {
        const worker = source.workers[0] as ManifestSource["workers"][number];
        const [first] = worker.variants as [ManifestSource["workers"][number]["variants"][number]];
        const second = { ...first, entry: "second.js", files: ["second.js", "data/greeting.txt"] };
        worker.variants = [first, second];
        delete (source.examples[0] as { expected?: string }).expected;
        return server;
      },
      (server) =>
        server
          .replace("data: greeting }", 'data: "hi, " }')
          .replace('serverInfo: { name: "echo" }', 'serverInfo: { name: "echo", version: "2" }'),
    );
    const found = report(await checkPackage(dir, options));
    // Each check once per variant, the second named by its index.
    expect(found).toContain("ok   server:js#1: run on world");
    expect(found).toContain(
      `FAIL server:js#1: as server:js: serverInfo {"name":"echo","version":"2"}, the first variant's {"name":"echo"}; Run on world printed "hi, world\\n", the first variant "hello, world\\n"`,
    );
  });

  describe("a program that asks for input (D97)", () => {
    /** The echo worker, whose Run asks for lines until the end of input: ok only if it heard alpha and beta. */
    const asking = (declares = true) =>
      echo((server, source) => {
        if (declares)
          for (const variant of source.workers[0]?.variants ?? []) variant.features = ["input"];
        // The lines are the first example's: the other would meet the end of input.
        source.examples.pop();
        delete source.readsFiles;
        return server
          .replace(
            "var documents = {};",
            `var documents = {};
var waiting = {};
function ask(id) {
  return new Promise(function (resolve) {
    waiting["w" + id] = resolve;
    postMessage(JSON.stringify({ jsonrpc: "2.0", id: "w" + id, method: "playground/input", params: { request: id, prompt: "Name?" } }));
  });
}
function hear(id, got) {
  return ask(id).then(function (r) {
    if (r.text === undefined) return got;
    got.push(r.text);
    return hear(id, got);
  });
}`,
          )
          .replace(
            "  if (m.id === undefined) return;",
            '  if (m.id === undefined) return;\n  if (typeof m.id === "string" && waiting[m.id]) {\n    waiting[m.id](m.result || {});\n    delete waiting[m.id];\n    return;\n  }',
          )
          .replace(
            "return started.then(function (greeting) {",
            "return hear(m.id, []).then(function (got) { return started.then(function (greeting) {",
          )
          .replace(
            'result: { status: "ok", items: [{ kind: "text/x-ansi"',
            'result: { status: got.join(",") === "alpha,beta" ? "ok" : "error", items: [{ kind: "text/x-ansi"',
          )
          .replace(
            '\n      });\n    }\n    if (m.params.output === "session")',
            '\n      }); });\n    }\n    if (m.params.output === "session")',
          );
      });

    it("answers each request from the `input` option, then with the end of input", async () => {
      const { documentContext: _, ...rest } = options;
      expect(
        report(await checkPackage(await asking(), { ...rest, input: ["alpha", "beta"] })),
      ).not.toContain("FAIL");
    });

    it("gives no line to a package that does not declare `input`, as a page would not", async () => {
      expect(
        report(await checkPackage(await asking(false), { ...options, input: ["alpha", "beta"] })),
      ).toContain("FAIL server:js: input: lines were given, and no variant declares the feature");
    });

    it("names no feature without the option: the request is refused and the program hears nothing", async () => {
      expect(report(await checkPackage(await asking(), options))).toMatch(
        /FAIL server:js: Run on world: statuses run: error, expected ok/,
      );
    });
  });

  it("fails a grammar the JavaScript regex engine cannot take", async () => {
    const dir = await echo();
    await writeFile(
      join(dir, "echo.tmLanguage.json"),
      JSON.stringify({
        name: "echo",
        scopeName: "source.echo",
        patterns: [{ match: "(unclosed", name: "x" }],
      }),
    );
    expect(report(await checkPackage(dir, options))).toMatch(/FAIL grammar: /);
  });
});

describe.concurrent("the kit's checks of D67", () => {
  it("fails a feature of the editor when the server does not answer as asked", async () => {
    const wrong = report(
      await checkPackage(await echo(), {
        ...options,
        inlayHints: { ...features.inlayHints, contains: "nothing" },
        signatureHelp: { ...features.signatureHelp, contains: "other(" },
        definition: { ...features.definition, target: { line: 3 } },
        wordCompletion: { ...features.wordCompletion, label: "echoback" },
      }),
    );
    expect(wrong).toMatch(/FAIL server:js: inlay hints: "nothing" not among/);
    expect(wrong).toMatch(/FAIL server:js: signature help: "other\(" not among/);
    expect(wrong).toMatch(/FAIL server:js: definition: starts at 0:0, expected 3/);
    expect(wrong).toMatch(/FAIL server:js: word completion: echoback has none of the word/);
  });

  it("needs the manifest's wordChars for word completion", async () => {
    const dir = await echo((s, source) => {
      delete source.editor;
      return s;
    });
    expect(report(await checkPackage(dir, { ...options, ...features }))).toMatch(
      /FAIL server:js: word completion: the manifest has no editor.wordChars/,
    );
  });

  it("matches a hover against its plain text, not the JSON that carries it", async () => {
    expect(hoverText({ kind: "markdown", value: "```ocaml\nint -> int\n```\n\nthe type" })).toBe(
      "int -> int\n\nthe type",
    );
    expect(hoverText(["a", { language: "x", value: "b" }])).toBe("a\n\nb");
    const dir = await echo((s) =>
      s.replace(
        /result: \{ contents: "echo: "[^}]*\}/,
        'result: { contents: { kind: "markdown", value: "```echo\\nint -> int\\n```" } }',
      ),
    );
    const hover = (contains: string) => ({
      ...options,
      hover: { text: "abc", line: 0, character: 1, contains },
    });
    expect(report(await checkPackage(dir, hover("int -> int")))).not.toContain("FAIL");
    // The fence and the JSON's quotes are not what a reader sees.
    expect(report(await checkPackage(dir, hover("```")))).toMatch(/FAIL server:js: hover: got/);
  });

  it("produces an output once for each trigger it declares", async () => {
    const dir = await echo((server, source) => {
      (source.outputs[2] as { triggers: string[] }).triggers = ["demand", "change"];
      return server.replace(
        '{ id: "graph", title: "Graph", triggers: ["demand"]',
        '{ id: "graph", title: "Graph", triggers: ["demand", "change"]',
      );
    });
    // Without `invalid`: the graph answers every document, and says so on its `change`.
    const { invalid: _, ...valid } = options;
    const findings = await checkPackage(dir, valid);
    expect(report(findings)).not.toContain("FAIL");
    const checks = findings.map((f) => f.check);
    expect(checks).toContain("server:js: graph (demand) on world");
    expect(checks).toContain("server:js: graph (change) on world");
  });

  it("runs an output at the ends of each parameter, and without them as with their defaults (D255)", async () => {
    const depth = {
      id: "depth",
      title: "Depth",
      type: "integer",
      default: 2,
      minimum: 0,
      maximum: 9,
    };
    const params = [depth, { id: "loud", title: "Loud", type: "boolean", default: false }];
    /** The echo package whose run says its depth, and what `missing` gives where a host sends none. */
    const deep = (missing: string) =>
      echo((server, source) => {
        Object.assign(source.outputs[0] as object, { params });
        return server.replace(
          "if (m.params.argv !== undefined)",
          `if (text.indexOf("[file ") < 0) text += m.params.args ? m.params.args.depth : ${missing}; $&`,
        );
      });
    const dir = await deep("2");
    await writeFile(join(dir, "examples", "world.out"), "hello, world\n2");
    const findings = await checkPackage(dir, options);
    expect(report(findings)).not.toContain("FAIL");
    expect(findings.map((f) => f.check.replace("server:js: ", ""))).toEqual(
      expect.arrayContaining([
        "run parameter depth=0",
        "run parameter depth=9",
        "run parameter loud=true",
        "run without its parameters does as with their defaults",
      ]),
    );
    // What differs from run to run by itself, such as a time, is no difference, though it may be the same at some runs.
    for (const time of ['2; text += " " + performance.now()', "(globalThis.odd = !globalThis.odd)"])
      expect(report(await checkPackage(await deep(time), options))).toMatch(
        /ok {3}server:js: run without its parameters does as with their defaults/,
      );
    const other = await deep("7");
    await writeFile(join(other, "examples", "world.out"), "hello, world\n2");
    expect(report(await checkPackage(other, options))).toMatch(
      /FAIL server:js: run without its parameters does as with their defaults: without: "ok: .*7", with the defaults: "ok: .*2"/,
    );
  }, 30_000);

  it("composes an example's hidden parts, tells where the code starts, sends the tests, and honours the terminator", {
    timeout: 30_000,
  }, async () => {
    const hidden = {
      "examples/world.setup": "S\n",
      "examples/world.prelude": "P",
      "examples/world.tests": "world",
    };
    const composes = (server: string, source: ManifestSource) => {
      (source as { document?: unknown }).document = { terminator: ";;" };
      Object.assign(source.examples[0] as object, {
        setup: "examples/world.setup",
        prelude: "examples/world.prelude",
        tests: "examples/world.tests",
      });
      delete source.examples[1]?.expected;
      return server.replace(
        "text: text }",
        'text: text + "|" + (own === undefined ? contexts[m.params.textDocument.uri] : m.params.textDocument).firstLine + "|tests:" + m.params.tests }',
      );
    };
    const dir = await echo(composes, undefined, hidden);
    await writeFile(
      join(dir, "examples", "world.out"),
      "hello, S\n;;\nP\n;;\nworld\n|4|tests:world",
    );
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
    await writeFile(join(dir, "examples", "world.out"), "hello, world\n|0|tests:world");
    expect(report(await checkPackage(dir, options))).toMatch(/FAIL server:js: Run on world/);
  });

  it("holds an output that answers a page's tests to them (D193)", async () => {
    const checked = async (
      edit?: (server: string, source: { examples: object[] }) => string,
      tests = "world\n",
    ) => {
      const dir = await echo((s, source) => (edit ? edit(s, source as never) : s), undefined, {
        "examples/world.tests": tests,
      });
      return report(await checkPackage(dir, options));
    };
    const good = await checked();
    expect(good).not.toContain("FAIL");
    for (const what of [
      "on the tests of world",
      "on the tests of world, with no code",
      "on world without its tests",
    ])
      expect(good).toContain(`ok   server:js: check ${what}`);
    expect(await checked(undefined, "world\nmoon\n")).toMatch(
      /FAIL server:js: check on the tests of world: fails 1 of 2 checks: "prints moon/,
    );
    // A skipped test beside one that passes is no failure, and alone it proves nothing (D237).
    expect(await checked(undefined, "world\nskip moon: later\n")).not.toContain("FAIL");
    expect(await checked(undefined, "skip moon: later\n")).toMatch(
      /FAIL server:js: check on the tests of world: every test was skipped/,
    );
    expect(await checked((s) => s.replace("text.indexOf(line) >= 0", "true"))).toMatch(
      /FAIL server:js: check on the tests of world, with no code: passed/,
    );
    expect(
      await checked((s) =>
        s.replace("var verdicts = [];", 'var verdicts = [{ name: "a", ok: true }];'),
      ),
    ).toMatch(/FAIL server:js: check on world without its tests: gave 1 verdicts/);
    const none = await checked((s, source) => {
      delete (source.examples[0] as { tests?: string }).tests;
      return s;
    });
    expect(none).not.toContain("FAIL");
    expect(none).toMatch(/check on an example's tests: not proved: no example has tests/);
  });

  it("compares each output's printed text with the file that `expected` names for it", async () => {
    const dir = await echo((s, source) => {
      Object.assign(source.examples[0] as object, {
        expected: { run: "examples/world.out", lines: "examples/world.lines" },
      });
      return s;
    });
    await writeFile(join(dir, "examples", "world.lines"), "line\nworld\n\n");
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
    await writeFile(join(dir, "examples", "world.lines"), "line\nwrong\n");
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL server:js: lines text on world: printed "line\\nworld\\n\\n"/,
    );
    const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
    manifest.examples[0].expected = { none: "examples/world.out" };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL example world: its `expected` names none, which is no output/,
    );
  });

  it("writes the expected files in update mode, relative to the examples' directory", async () => {
    const dir = await echo((s, source) => {
      Object.assign(source.examples[0] as object, {
        expected: { run: "examples/world.out", lines: "examples/world.lines" },
      });
      return s;
    });
    await writeFile(join(dir, "examples", "world.out"), "stale");
    const update = await mkdtemp(join(tmpdir(), "kit-update-"));
    const findings = await checkPackage(dir, { ...options, update });
    expect(report(findings)).not.toContain("FAIL");
    expect(await readFile(join(update, "world.out"), "utf8")).toBe("hello, world\n");
    expect(await readFile(join(update, "world.lines"), "utf8")).toBe("line\nworld\n\n");
    // Also where a second start of the outputs alone meets an example that has no file yet.
    const two = await roles();
    const manifest = JSON.parse(await readFile(join(two, "manifest.json"), "utf8"));
    manifest.examples[0].expected = "examples/new.out";
    await writeFile(join(two, "manifest.json"), JSON.stringify(manifest));
    expect(report(await checkPackage(two, { patienceMs: 5000, update }))).not.toContain("FAIL");
  });

  it("warns of markup scopes in the grammar, and fails nothing for them", async () => {
    const dir = await echo();
    await writeFile(
      join(dir, "echo.tmLanguage.json"),
      JSON.stringify({
        name: "echo",
        scopeName: "source.echo",
        patterns: [{ match: "x", name: "markup.italic.echo" }],
      }),
    );
    const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
    manifest.grammar.hash = undefined;
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
    // The compiled form belongs to the grammar it was made from (D121): this one is stale.
    expect(report(await checkPackage(dir, options))).toContain(
      "FAIL compiled grammar: it was made for another grammar file",
    );
    manifest.grammar.compiled = undefined;
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
    const text = report(await checkPackage(dir, options));
    expect(text).toMatch(/ok {3}grammar scopes: warning: markup scopes markup\.italic\.echo/);
    expect(text).not.toContain("FAIL");
  });

  it("ignores `replaces` and `parts` when it compares the capability with the manifest", async () => {
    const dir = await echo((s, source) => {
      const run = source.outputs[0] as ManifestSource["outputs"][number];
      source.outputs[0] = {
        ...run,
        replaces: ["output"],
        parts: [{ id: "whole", title: "All", kinds: run.kinds }],
      };
      source.groups = [{ id: "both", title: "Both", shows: [run.id, "graph"] }];
      return s;
    });
    expect(report(await checkPackage(dir, options))).not.toContain("FAIL");
  });

  it("fails parts and groups that do not hold together (D174)", async () => {
    const dir = await echo();
    const file = join(dir, "manifest.json");
    const manifest = JSON.parse(await readFile(file, "utf8")) as ManifestSource;
    manifest.groups = [{ id: "both", title: "Both", shows: ["graph", "gone"] }];
    await writeFile(file, JSON.stringify(manifest));
    expect(report(await checkPackage(dir, options))).toMatch(
      /FAIL manifest: .*group both shows gone/,
    );
  });

  describe("the additions of D84", () => {
    it("fails an output that refuses the input it declared it takes", async () => {
      const dir = await echo((s) =>
        s.replace(
          "if (m.params.stdin !== undefined) text",
          'if (m.params.stdin !== undefined) return send({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "no stdin" } }); text',
        ),
      );
      expect(report(await checkPackage(dir, options))).toMatch(
        /FAIL server:js: run takes stdin and argv: .*no stdin/,
      );
    });

    it("fails a worker that runs the open document where the run has a text of its own (D145)", async () => {
      const dir = await echo((s) => s.replace("own === undefined ? ", "true ? "));
      expect(report(await checkPackage(dir, options))).toMatch(
        /FAIL server:js: run on a text sent with the run: gave .*not the open document/,
      );
    });

    it("sends a change with a range to a worker that asks for those, and says where it could not", async () => {
      const taken = "documents[m.params.textDocument.uri] = m.params.contentChanges[0].text;";
      const applied = `m.params.contentChanges.forEach(function (c) {
        var uri = m.params.textDocument.uri, lines = documents[uri].split("\\n");
        if (!c.range) return void (documents[uri] = c.text);
        var at = function (p) { return lines.slice(0, p.line).join("\\n").length + (p.line ? 1 : 0) + p.character; };
        documents[uri] = documents[uri].slice(0, at(c.range.start)) + c.text + documents[uri].slice(at(c.range.end));
        changed[uri] = true;
      });`;
      const three = { ...options, diagnostic: { text: "!one\nfine\n!two\nfine\n!three" } };
      const of = async (change: string, given: object = three, examples = true) =>
        (
          await checkPackage(
            await echo((s, source) => {
              if (!examples) source.examples = [];
              // A list of diagnostics has no order: after a change this one is the other way round.
              return `var changed = {};\n${s}`
                .replace("textDocumentSync: 1", "textDocumentSync: 2")
                .replace(taken, change)
                .replace("diagnostics: out", "diagnostics: changed[uri] ? out.reverse() : out");
            }),
            given,
          )
        ).filter((f) => !f.ok || f.check.endsWith("a change with a range"));
      const checks = ["run", "check", "diagnostics"].map(
        (what) => `server:js: ${what} after a change with a range`,
      );
      expect(await of(applied)).toEqual(checks.map((check) => ({ check, ok: true })));
      expect(await of(taken)).toEqual(
        checks.map((check) => ({
          check,
          ok: false,
          message: expect.stringMatching(/for the same text .*replaces that range alone$/),
        })),
      );
      const { diagnostic: _, ...none } = options;
      const short = { ...none, diagnostic: { text: "!" } };
      for (const given of [none, short])
        expect((await of(taken, given, false)).filter((f) => f.check.endsWith("a range"))).toEqual(
          [
            ["outputs", /^not proved: .* an example of three characters or more .* prints/],
            ["diagnostics", /^not proved: .* the option `diagnostic`, .* three characters or more/],
          ].map(([what, message]) => ({
            check: `server:js: ${what} after a change with a range`,
            ok: true,
            message: expect.stringMatching(message as RegExp),
          })),
        );
    });

    it("fails a worker that refuses a run with files (D96)", async () => {
      const dir = await echo((s) =>
        s.replace(
          "if (m.params.stdin !== undefined) text",
          'if (contexts[m.params.textDocument.uri].files.length && contexts[m.params.textDocument.uri].afterLength) return send({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "no files" } }); if (m.params.stdin !== undefined) text',
        ),
      );
      expect(report(await checkPackage(dir, options))).toMatch(
        /FAIL server:js: run with files: .*no files/,
      );
    });

    // The kit waits for the answer that never comes, then goes on.
    it("fails a value of an option that the worker does not answer", async () => {
      const dir = await echo((s) =>
        s.replace(
          'if (m.params.options && m.params.options.mode === "upper")',
          'if (m.params.options && m.params.options.mode === "upper") return; if (false)',
        ),
      );
      const text = report(await checkPackage(dir, options));
      expect(text).toMatch(/FAIL server:js: run option mode=upper: .*5000 ms/);
      expect(text).toContain("ok   l10n de");
    });

    // Its patience is longer than the test may take: nothing waits for a worker that is gone.
    it("fails with a worker's own words the value it ends at, and at once what comes after", async () => {
      const dir = await echo((s) =>
        s.replace(
          'm.params.options.mode === "upper"',
          'm.params.options.mode === "upper" && (function () { throw new Error("boom"); })()',
        ),
      );
      const text = report(await checkPackage(dir, { ...options, patienceMs: 120_000 }));
      expect(text).toContain("ok   server:js: run option mode=as-is");
      expect(text).toMatch(/FAIL server:js: run option mode=upper: .*worker server: .*boom/);
      expect(text).toMatch(/FAIL server:js: graph follows the cursor \(end\): .*boom/);
      expect(text).toMatch(/FAIL server:js: cancel: .*boom/);
      // The session's checks start workers of their own: they fail as fast.
      expect(text).toContain("ok   server:js: session hover");
      const mute = await echo((s) =>
        s.replace("function diagnostics(uri) {", '$&\n  throw new Error("no list");'),
      );
      const said = report(await checkPackage(mute, { ...options, patienceMs: 120_000 }));
      for (const check of ["diagnostics", "session diagnostics", "session hover"])
        expect(said).toMatch(new RegExp(`FAIL server:js: ${check}: .*no list`));
    });

    it("fails a features list that is not one, and counts none as fine", async () => {
      const dir = await echo((s) =>
        s.replace("playground: { version: 1 }", 'playground: { version: 1, features: ["a", "a"] }'),
      );
      expect(report(await checkPackage(dir, options))).toMatch(/FAIL server:js: features/);
    });

    it("fails a translation that names what the manifest does not declare", async () => {
      const dir = await echo();
      await writeFile(
        join(dir, "l10n", "de.json"),
        JSON.stringify({
          outputs: {
            gone: { title: "x" },
            run: { options: { mode: { values: { odd: "y" } } }, parts: { figures: "p" } },
          },
          groups: { proof: "g" },
          examples: { nope: "z" },
        }),
      );
      const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
      await assemble(dir, source);
      const text = report(await checkPackage(dir, options));
      expect(text).toMatch(/FAIL l10n de: output gone is not declared/);
      expect(text).toContain("option mode of run has no value odd");
      expect(text).toContain("output run has no part figures; group proof is not declared");
      expect(text).toContain('example "nope" is not declared');
    });

    it("fails symbols whose table is no table, or changed after assembly (D260)", async () => {
      const dir = await echo();
      const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
      const table = join(dir, "symbols.json");
      const named = { ...source, editor: { abbreviations: { path: "symbols.json" } } };
      await writeFile(table, '{ "a b": "→" }');
      await assemble(dir, named);
      const text = report(await checkPackage(dir, options));
      expect(text).toContain('FAIL symbols: (root): "a b" is no name');
      await writeFile(table, '{ "to": "→" }');
      const changed = report(await checkPackage(dir, options));
      expect(changed).toContain("ok   symbols");
      expect(changed).toContain("FAIL file symbols.json");
    });

    it("fails a project source or translation changed after assembly", async () => {
      const dir = await echo();
      await writeFile(join(dir, "project", "README.txt"), "changed");
      await writeFile(join(dir, "l10n", "de.json"), "{}");
      const text = report(await checkPackage(dir, options));
      expect(text).toContain("FAIL file project/README.txt");
      expect(text).toContain("FAIL file l10n/de.json");
    });
  });
});
