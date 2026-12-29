import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { writeEngine } from "../build/engines.ts";
import { startEngines } from "./engines.ts";
import { CheckedDiagnostics, declaresChecking } from "./language.ts";
import { type HostFeature, type Manifest, PlaygroundError } from "../protocol/index.ts";
import {
  checkPackage,
  hoverText,
  itemsToText,
  type RemoteOptions,
  type ProduceOptions,
  RpcError,
  type RunError,
  type RunTextOptions,
  type StartOptions,
  startPackage,
} from "./index.ts";

/** A copy of the package sources in `from`, assembled as a build does, after `change` (and `edit` of its first worker). */
async function built(
  from: string,
  change: (source: ManifestSource) => ManifestSource = (source) => source,
  edit?: (server: string) => string,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "language-"));
  await cp(from, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  const server = join(dir, source.workers[0]?.variants[0]?.entry ?? "");
  if (edit) await writeFile(server, edit(await readFile(server, "utf8")));
  await assemble(dir, change(source));
  return dir;
}

const echo = () => built(join(import.meta.dirname, "fixtures", "echo"));

/**
 * The echo package whose variant declares `checking` and whose worker checks in two parts: on each
 * open it says the first line is left, publishes the empty list, then the whole list and that
 * nothing is left; and whose Run says that it begins, asks for a line (`playground/input`) and
 * prints what it heard.
 */
const asking = (edit = (text: string) => text) =>
  built(
    join(import.meta.dirname, "fixtures", "echo"),
    (source) => {
      const [variant] = (source.workers[0] as ManifestSource["workers"][number]).variants;
      (variant as { features?: string[] }).features = ["checking"];
      return source;
    },
    (server) =>
      edit(server)
        .replace(
          "function diagnostics(uri) {",
          `var asked = {};
function checking(uri, ranges) {
  send({ jsonrpc: "2.0", method: "playground/checking", params: { textDocument: { uri: uri }, ranges: ranges } });
}
function diagnostics(uri) {
  checking(uri, [{ start: { line: 0, character: 0 }, end: { line: 1, character: 0 } }]);
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: [] } });
  setTimeout(function () { whole(uri); checking(uri, []); }, 20);
}
function whole(uri) {`,
        )
        .replace(
          "  if (m.id === undefined) return;",
          `  if (m.id === undefined) return;
  if (asked[m.id]) {
    asked[m.id](m.error ? "refused " + m.error.code : m.result.eof ? "the end" : m.result.text);
    return delete asked[m.id];
  }`,
        )
        .replace(
          "return started.then(function (greeting) {",
          `return new Promise(function (heard) {
        asked["in" + m.id] = heard;
        send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: [] } });
        send({ jsonrpc: "2.0", id: "in" + m.id, method: "playground/input", params: { request: m.id } });
      }).then(function (line) { text = line; return started; }).then(function (greeting) {`,
        ),
  );

describe.concurrent("a language's own checks, through @paidia/core/conformance", () => {
  it("tells the package what a page can do, as the kit does", async () => {
    const dir = await built(join(import.meta.dirname, "fixtures", "echo"), undefined, (server) =>
      server.replace(
        "    var host =",
        `    var can = (m.params.capabilities.textDocument || {}).completion;
    if (!can || !can.completionItem.snippetSupport)
      return send({ jsonrpc: "2.0", id: m.id, error: { code: -32600, message: "no page" } });
    var host =`,
      ),
    );
    const pkg = await startPackage(dir);
    await pkg.close();
    const refused = (await checkPackage(dir)).filter((f) => f.message?.includes("no page"));
    expect(refused).toEqual([]);
  });

  it("runs, asks and waits as a page does, and checks the package", async () => {
    const dir = await echo();
    const pkg = await startPackage(dir);
    try {
      expect(pkg.manifest.id).toBe("echo");
      expect(pkg.variant).toBe(0);
      expect(pkg.initialized.capabilities).toHaveProperty("experimental.playground.version", 1);

      // The streamed greeting, then the answer's echo, printed as the host shows them.
      const uri = pkg.open("world");
      const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      expect(run.status).toBe("ok");
      expect(itemsToText(run.items)).toBe("hello, world");

      // The same URI opened again takes the new text, and its diagnostics are the new ones,
      // kept until the next open; a document with none waits until its limit.
      const heard: unknown[] = [];
      const stop = pkg.onNotification("textDocument/publishDiagnostics", (p) => heard.push(p));
      pkg.open("fine\n!wrong", { uri });
      const found = await pkg.diagnostics(uri);
      expect(found.map((d) => d.message)).toEqual(["a bang"]);
      expect(await pkg.diagnostics(uri)).toEqual(found);
      expect(heard).toHaveLength(1);
      stop();
      await expect(
        pkg.diagnostics("playground:///check/none", { timeoutMs: 50 }),
      ).rejects.toMatchObject({
        name: "PlaygroundError",
        code: "timeout",
        message: "no diagnostics for playground:///check/none within 50 ms: none published",
        ms: 50,
      });
      const hover = (await pkg.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 0, character: 1 },
      })) as { contents: unknown };
      expect(hoverText(hover.contents)).toContain("characters");

      // A document closed and opened again is open as the engine records it: the restart below
      // tells the worker its text.
      pkg.notify("textDocument/didClose", { textDocument: { uri } });
      pkg.open("again", { uri });

      // The worker refuses what it does not serve; a run past its limit is the page's timeout,
      // and the restarted worker runs again, which the client says.
      await expect(
        pkg.action({ output: "rich", textDocument: { uri }, item: "shout", action: "apply" }),
      ).rejects.toBeInstanceOf(RpcError);
      const hang = pkg.open("hang");
      const restarts = pkg.restarts;
      await expect(
        pkg.produce(
          { output: "session", textDocument: { uri: hang }, trigger: "run" },
          { timeoutMs: 300 },
        ),
      ).rejects.toMatchObject({
        name: "PlaygroundError",
        code: "timeout",
        output: "session",
        ms: 300,
      });
      const again = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      expect(itemsToText(again.items)).toBe("hello, again");
      expect(pkg.restarts).toBeGreaterThan(restarts);

      // Closing stops what waits.
      const waits = expect(pkg.diagnostics("playground:///check/never")).rejects.toMatchObject({
        code: "cancelled",
      });
      await pkg.close();
      await waits;
    } finally {
      await pkg.close();
    }
    await expect(pkg.request("textDocument/hover", {})).rejects.toThrow();
    const findings = await checkPackage(dir, { patienceMs: 5000 });
    expect(findings.filter((f) => !f.ok)).toEqual([]);
  });

  it("runs a text in one call, and a run that fails carries what it showed until then", async () => {
    // A run of `hang` prints on both streams, and never ends.
    const dir = await built(join(import.meta.dirname, "fixtures", "echo"), undefined, (server) =>
      server.replace(
        'if (m.params.output === "run") {',
        `if (m.params.output === "run") {
      var ansi = function (stream, text) { return { kind: "text/x-ansi", data: { stream: stream, text: text } }; };
      var said = [ansi("stdout", "\\u001b[31mred"), ansi("stderr", "oh"), ansi("stdout", "\\u001b[0m.\\n")];
      if (text === "hang") return send({ jsonrpc: "2.0", method: "playground/items", params: { request: m.id, items: said } });`,
      ),
    );
    const pkg = await startPackage(dir);
    try {
      const ran = await pkg.run("own\nreader", {
        stdin: "<in>",
        argv: ["a", "b"],
        options: { mode: "upper" },
        files: [{ name: "x.txt", text: "abc" }],
        firstLine: 1,
      });
      expect(ran).toMatchObject({ status: "ok", stderr: "", diagnostics: [], verdicts: [] });
      expect(ran.stdout).toBe("OWN\nREADER\n[file x.txt: 3]<in>a b");
      expect(itemsToText(ran.items)).toBe(`hello, ${ran.stdout}`);
      expect((await pkg.run("a", { tests: "a\nb" })).verdicts.map((v) => v.ok)).toEqual([
        true,
        false,
      ]);
      // An output that Run does not start, by its name.
      const lines = await pkg.run("!no", { output: "lines" });
      expect([lines.status, lines.diagnostics[0]?.message]).toEqual(["error", "a bang"]);
      const session = { output: "session", session: "one" };
      await pkg.run("def x", session);
      expect(itemsToText((await pkg.run("use x", session)).items)).toContain("x: defined");

      const failed = await pkg.run("hang", { timeoutMs: 300 }).then(
        () => undefined,
        (error: RunError) => error,
      );
      expect(failed).toMatchObject({ name: "PlaygroundError", code: "timeout", output: "run" });
      expect(failed?.shown).toMatchObject({ stdout: "red.\n", stderr: "oh" });
      expect((await pkg.run("again")).status).toBe("ok");

      // An abort rejects with the caller's own reason, untouched.
      const stop = new AbortController();
      const mine = new Error("mine");
      const { signal } = stop;
      const onItems = () => stop.abort(mine);
      const stopped = await pkg.run("hang", { signal, onItems }).catch((error: unknown) => error);
      expect(stopped).toBe(mine);
      expect(stopped).not.toHaveProperty("shown");
      await expect(pkg.run("a", { signal })).rejects.toBe(mine);

      for (const [wrong, named] of [
        [{ firstLine: -1 }, "firstLine"],
        [{ firstLine: 1.5 }, "firstLine"],
        [{ stdinn: "a" }, "stdinn"],
      ] as const)
        await expect(pkg.run("a", wrong as RunTextOptions)).rejects.toThrow(
          expect.objectContaining({
            name: "TypeError",
            message: expect.stringMatching(`^run: options: .*${named}`),
          }),
        );
      await expect(pkg.run("a", { output: "none" })).rejects.toThrow("no output none");
      await expect(pkg.run("a", { firstLine: 1 })).rejects.toThrow("the text has no line 1");
    } finally {
      await pkg.close();
    }
  });

  it("starts the variant asked for, whatever this Node.js lacks, and refuses one it lacks", async () => {
    const degrade = join(import.meta.dirname, "..", "..", "tests", "packages", "degrade");
    const dir = await built(degrade);
    // The fallback first: its probes (none) are a subset of the other's, which still runs.
    const swapped = await built(degrade, (source) => ({
      ...source,
      workers: source.workers.map((w) => ({ ...w, variants: [...w.variants].reverse() })),
    }));
    for (const [from, variant] of [
      [dir, 0],
      [dir, 1],
      [swapped, 1],
    ] as const) {
      const pkg = await startPackage(from, { variant });
      expect(pkg.variant).toBe(variant);
      const uri = pkg.open("typed");
      const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      expect(itemsToText(run.items)).toContain("typed");
      await pkg.close();
    }
    await expect(startPackage(dir, { variant: 2 })).rejects.toThrow(
      new TypeError("startPackage: variant must be an integer from 0 to 1, the package's variants"),
    );
  });

  it("judges a variant's requirements as they hold in Node's worker threads (D160)", async () => {
    // A threaded build first, and one that runs on one core: the threads hold here.
    const dir = await built(join(import.meta.dirname, "fixtures", "echo"), (source) => ({
      ...source,
      workers: source.workers.map((w) => {
        const [only] = w.variants as [ManifestSource["workers"][number]["variants"][number]];
        return {
          ...w,
          variants: [
            { ...only, requires: ["threads"] },
            { ...only, lacks: ["one core"] },
          ],
        };
      }),
    }));
    const pkg = await startPackage(dir);
    try {
      expect(pkg.variant).toBe(0);
    } finally {
      await pkg.close();
    }
  });

  it("takes a remote-only worker's checking from its remote's features", () => {
    const remoteOnly = (features?: string[]) => ({
      workers: [
        { id: "main", serves: [], variants: [], remote: features ? { features } : {} },
      ] as unknown as Manifest["workers"],
    });
    expect(declaresChecking(remoteOnly(["checking"]), 0)).toBe(true);
    expect(declaresChecking(remoteOnly(), 0)).toBe(false);
  });

  it("is a host of the kinds that it is told, and rejects an item that such a host refuses", async () => {
    // A formula that comes to every host, with or without a text, alone or in the step of a trace.
    const dir = await built(join(import.meta.dirname, "fixtures", "echo"), undefined, (server) =>
      server.replace(
        "return either(",
        `var sum = { kind: "application/mathml+xml", data: { mathml: "<math><mi>x</mi></math>", alt: "x" } };
  if (words === "said") return Object.assign({ text: "x" }, sum);
  if (words === "bare") return sum;
  if (words === "step") return { kind: "application/vnd.playground.trace+json", data: { steps: [{ items: [sum] }] }, text: "x" };
  return either(`,
      ),
    );
    const [plain, trace] = ["text/x-ansi", "application/vnd.playground.trace+json"];
    const old = await startPackage(dir, { kinds: ["text/plain", plain] });
    const later = await startPackage(dir, { kinds: ["text/plain", plain, trace] });
    const now = await startPackage(dir);
    const kindsOf = async (pkg: typeof now, text: string) =>
      (await pkg.run(text)).items.slice(2).map((item) => item.kind);
    try {
      // The package looks at the host's kinds itself.
      expect(await kindsOf(now, "image x")).toEqual(["image/png"]);
      expect(await kindsOf(old, "image x")).toEqual(["text/plain"]);
      for (const words of ["said", "step"])
        expect(await kindsOf(old, `image ${words}`)).toHaveLength(1);
      expect(await kindsOf(now, "image bare")).toEqual(["application/mathml+xml"]);
      for (const [pkg, words] of [
        [old, "bare"],
        [later, "step"],
      ] as const) {
        const refused = await pkg.run(`image ${words}`).catch((error: unknown) => error);
        expect(refused).toMatchObject({
          name: "PlaygroundError",
          code: "protocol",
          output: "run",
          message: expect.stringContaining("application/mathml+xml without a `text`"),
          shown: { stdout: `image ${words}` },
        });
      }
    } finally {
      await Promise.all([old, later, now].map((pkg) => pkg.close()));
    }
  });

  it("refuses a directory that is not a package's, and options outside their schema", async () => {
    await expect(startPackage(1 as unknown as string)).rejects.toThrow(
      new TypeError("startPackage: dir must be the path of a built package's directory"),
    );
    await expect(startPackage(".", { variant: -1 })).rejects.toThrow(/^startPackage: options: /);
    const dir = await mkdtemp(join(tmpdir(), "language-"));
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ id: "x" }));
    await expect(startPackage(dir)).rejects.toThrow(/manifest\.json: /);
  });

  it("serves the host features it is given, as a page does, and names no other", async () => {
    const dir = await asking();
    const pkg = await startPackage(dir, { features: { checking: true, input: ["alpha"] } });
    const plain = await startPackage(dir);
    try {
      const printed: number[] = [];
      const run = (on: typeof pkg) =>
        on
          .produce(
            { output: "run", textDocument: { uri: on.open("x") }, trigger: "run" },
            { onItems: (items) => printed.push(items.length) },
          )
          .then((r) => itemsToText(r.items));
      // A line from the list, then the end of input; without the option, no such method.
      expect(await run(pkg)).toBe("hello, alpha");
      expect(await run(pkg)).toBe("hello, the end");
      expect(await run(plain)).toBe("hello, refused -32601");
      // The empty list that says that a run begins (D180) is no print of its program.
      expect(printed).toEqual([1, 1, 1]);
      // Diagnostics once the document is checked; without `checking`, the first published.
      const found = async (on: typeof pkg) =>
        (await on.diagnostics(on.open("!wrong"))).map((d) => d.message);
      expect(await found(pkg)).toEqual(["a bang"]);
      expect(await found(plain)).toEqual([]);
    } finally {
      await Promise.all([pkg.close(), plain.close()]);
    }
  });

  it("hears the first word on a document, however much the worker said of another", async () => {
    // Past the 30 a second a page takes, the rest wait for the next second.
    const many = (text: string) =>
      text.replace(
        "    diagnostics(m.params.textDocument.uri);",
        `    for (var i = 0; m.params.textDocument.text === "many" && i < 30; i++) checking(m.params.textDocument.uri, []);
$&`,
      );
    const pkg = await startPackage(await asking(many), { features: { checking: true } });
    try {
      pkg.open("many");
      const found = await pkg.diagnostics(pkg.open("!wrong"));
      expect(found.map((d) => d.message)).toEqual(["a bang"]);
    } finally {
      await pkg.close();
    }
  });

  it("runs every worker through a remote, as paidia check --engines does", async () => {
    const dir = await echo();
    const engines = await mkdtemp(join(tmpdir(), "language-engines-"));
    const cli = join(import.meta.dirname, "..", "build", "cli.ts");
    await writeEngine(dir, engines, { hosted: [process.execPath, cli] });
    const started = await startEngines(engines);
    const { remote } = started;
    try {
      const pkg = await startPackage(dir, { remote });
      try {
        expect(pkg.initialized).toHaveProperty("serverInfo.name", "echo");
        const uri = pkg.open("world");
        const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
        expect(itemsToText(run.items)).toBe("hello, world");
      } finally {
        await pkg.close();
      }
      // The remote refuses a build it lacks: the start fails with its reason, and runs nothing here.
      const other = await built(join(import.meta.dirname, "fixtures", "echo"), (source) => ({
        ...source,
        version: "2.0.0",
      }));
      await expect(startPackage(other, { remote })).rejects.toMatchObject({
        code: "remote-refused",
      });
      await expect(startPackage(dir, { remote, variant: 0 })).rejects.toThrow(
        /^startPackage: options: variant chooses/,
      );
    } finally {
      await started.close();
    }
  });
});

it("ends a stopped loop, or a check without an end, with its worker on the remote, and sends again the run behind it (D180, D208)", async () => {
  const tests = join(import.meta.dirname, "..", "..", "tests", "packages");
  const dir = await built(
    join(tests, "interrupt"),
    (source) => ({
      ...source,
      workers: source.workers.map(({ variants, ...worker }) => ({
        ...worker,
        serves: ["outputs", "lsp"],
        variants: variants.slice(1),
      })),
    }),
    (worker) => worker.replace("var checks = false", "var checks = true"),
  );
  const engines = await mkdtemp(join(tmpdir(), "language-engines-"));
  const cli = join(import.meta.dirname, "..", "build", "cli.ts");
  await writeEngine(dir, engines, { hosted: [process.execPath, cli] });
  const started = await startEngines(engines);
  const pkg = await startPackage(dir, { remote: started.remote });
  try {
    const run = (code: string, more: ProduceOptions = {}) =>
      pkg.produce(
        { output: "run", textDocument: { uri: pkg.open(code) }, trigger: "run" },
        { timeoutMs: 60_000, ...more },
      );
    const stop = new AbortController();
    const looping = new Promise<void>((resolve) => {
      const loop = run("loop", { signal: stop.signal, onItems: () => resolve() });
      loop.catch(() => {});
    });
    await looping;
    const other = run("fine");
    stop.abort(new PlaygroundError("cancelled", "stopped"));
    expect(itemsToText((await other).items)).toBe("run 1");
    expect(pkg.restarts).toBe(1);

    pkg.open("endless");
    const behind = run("fine", { timeoutMs: 1000 });
    // The 30 s that a check may take are over at the run's own limit.
    const now = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => now() + 30_000);
    expect(itemsToText((await behind).items)).toBe("run 1");
    expect(pkg.restarts).toBe(2);
  } finally {
    vi.restoreAllMocks();
    await pkg.close();
    await started.close();
  }
});

describe("CheckedDiagnostics", () => {
  const left = (version: number, n: number) => ({
    textDocument: { uri: "u", version },
    ranges: Array.from({ length: n }, () => ({})),
  });

  it("takes the first list, unless the worker said it had ranges left (D162)", () => {
    const declared = new CheckedDiagnostics<string>(true);
    declared.opened("u", 1);
    // No playground/checking at all: the protocol does not promise one.
    declared.published("u", "first");
    expect(declared.now("u")).toBe("first");
    declared.opened("u", 2);
    declared.checking(left(2, 1));
    declared.published("u", "part");
    expect(declared.now("u")).toBeUndefined();
    declared.checking(left(1, 0)); // of older text
    expect(declared.now("u")).toBeUndefined();
    declared.published("u", "whole");
    declared.checking(left(2, 0));
    expect(declared.now("u")).toBe("whole");
    // Undeclared, the host did not name the feature: a checking changes nothing.
    const plain = new CheckedDiagnostics<string>(false);
    plain.opened("u", 1);
    plain.checking(left(1, 1));
    plain.published("u", "first");
    expect(plain.now("u")).toBe("first");
  });
});

describe("startPackage's options", () => {
  it("name a remote as the kit does, and the host features a page serves", () => {
    expectTypeOf<StartOptions["remote"]>().toEqualTypeOf<RemoteOptions | undefined>();
    expectTypeOf<StartOptions>().not.toHaveProperty("engines");
    // Each host feature of the protocol but a canvas, on which nothing draws under Node.js.
    expectTypeOf<keyof NonNullable<StartOptions["features"]>>().toEqualTypeOf<
      Exclude<HostFeature, "canvas">
    >();
    expectTypeOf<NonNullable<StartOptions["features"]>["input"]>().toEqualTypeOf<
      readonly string[] | undefined
    >();
  });
});
