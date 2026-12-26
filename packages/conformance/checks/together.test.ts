/**
 * The kit's check of runs at the same time (docs/plan.md D183), on the echo fixture: a program whose
 * first line is "wait" prints, waits for a timer and prints again, one that starts with "ask" prints
 * the reader's line, and `mixed` says which state of a run the worker keeps in one place for all.
 */
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "../../build/assemble.ts";
import { checkPackage, type KitOptions } from "../kit.ts";

type Mixed =
  | "nothing"
  | "queued"
  | "printer"
  | "reader"
  | "stop"
  | "text"
  | "clock"
  | "end"
  | "close"
  | "leave"
  | "shutdown";

const PROGRAMS = `
var mixed = MIXED, asks = false;
var latest, busy = 0, runs = 0;
var printer, reader, turn = Promise.resolve(), readers = {}, stops = {};
function program(id, text) {
  function begin() {
    printer = id;
    latest = text;
    busy++;
    if (mixed === "end" && busy > 1) throw new Error("two at once");
    if (text === "break") throw new Error("one alone");
    print(id, "begin " + text);
    return asks && text.indexOf("ask") === 0
      ? new Promise(function (resolve, reject) {
          reader = readers[id] = resolve;
          stops[id] = reject;
          send({ jsonrpc: "2.0", id: "line " + id, method: "playground/input", params: { request: id } });
        })
      : new Promise(function (resolve, reject) {
          stops[id] = reject;
          setTimeout(resolve, 30, "waited");
        });
  }
  function end(line) {
    if (mixed === "text") line = "ran " + latest;
    if (mixed === "shutdown") line = busy > 1 ? "beside" : "alone";
    // A time: longer beside others, and "wait B" takes one or another also alone.
    if (mixed === "clock") {
      if (text === "wait B") line = "took " + (2 + (runs++ % 2)) + " ms";
      else line = busy > 1 ? "took 2 ms\\ntook 3 ms" : "took 1 ms\\ntook 1 ms";
    }
    busy--;
    print(id, line);
    send({ jsonrpc: "2.0", id: id, result: { status: "ok", items: [] } });
  }
  function stopped() {
    send({ jsonrpc: "2.0", id: id, error: { code: -32800, message: "stopped" } });
  }
  if (mixed !== "queued") return begin().then(end, stopped);
  turn = turn.then(begin).then(end, stopped);
}
function print(id, line) {
  var item = { kind: "text/x-ansi", data: { stream: "stdout", text: line + "\\n" } };
  send({ jsonrpc: "2.0", method: "playground/items", params: { request: mixed === "printer" ? printer : id, items: [item] } });
}
function answered(m) {
  var id = Number(String(m.id).slice(5));
  if (m.error) return stops[id]();
  (mixed === "reader" ? reader : readers[id])(m.result.eof ? "the end" : m.result.text);
}
function stop(id) {
  if (mixed === "stop") Object.keys(stops).forEach(function (one) { stops[one](); });
  else if (stops[id]) stops[id]();
}
`;

/** What the check says of the echo package with these programs, its one example being `example`. */
async function together(mixed: Mixed, example: string, options: KitOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), "kit-together-"));
  await cp(join(import.meta.dirname, "..", "fixtures", "echo"), dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  source.examples = [{ name: "first", path: "examples/world.echo" }];
  for (const variant of source.workers[0]?.variants ?? []) variant.features = ["input"];
  await writeFile(join(dir, "examples", "world.echo"), example);
  const server = await readFile(join(dir, "server.js"), "utf8");
  await writeFile(
    join(dir, "server.js"),
    PROGRAMS.replace("MIXED", JSON.stringify(mixed)) +
      server
        .replace(
          "  if (m.id === undefined) return;",
          `  if (m.method === "$/cancelRequest") return stop(m.params.id);
  if (m.method === "textDocument/didClose") {
    var several = Object.keys(documents).length > 1;
    if (mixed === "close" && several) throw new Error("two open");
    if (mixed === "leave" && several) return close();
    delete documents[m.params.textDocument.uri];
  }
  if (m.id === undefined) return;
  if (m.method === undefined) return answered(m);
  if (mixed === "shutdown" && m.method === "shutdown") throw new Error("boom at shutdown");
  if (m.method === "initialize")
    asks = m.params.capabilities.experimental.playground.features.indexOf("input") >= 0;`,
        )
        .replace(
          'if (m.params.output === "run") {',
          `if (m.params.output === "run") {
      if (/^(wait|ask|break)/.test(text)) return program(m.id, text);`,
        ),
  );
  return check(dir, source, options);
}

async function check(dir: string, source: ManifestSource, options: KitOptions) {
  await assemble(dir, source);
  const findings = await checkPackage(dir, { patienceMs: 5000, ...options });
  const [finding] = findings.filter((f) => f.check.endsWith(": runs together"));
  return finding;
}

/** The same of a worker on `serve()` with one place for who prints, and `more` as its options. */
async function served(more: string) {
  const dir = await mkdtemp(join(tmpdir(), "kit-together-"));
  await cp(join(import.meta.dirname, "..", "fixtures", "echo"), dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  source.examples = [{ name: "first", path: "examples/world.echo" }];
  const outputs = source.outputs.map((o) => o.id);
  await build({
    stdin: {
      contents: `import { serve } from "./index.ts";
let print;
const run = async (ctx) => {
  print = ctx.print;
  print("stdout", "begin " + ctx.document.text);
  await new Promise((resolve) => setTimeout(resolve, 30));
  print("stdout", "end " + ctx.document.text);
  return "ok";
};
serve({ name: "shares", produce: { ...Object.fromEntries(${JSON.stringify(outputs)}.map((id) => [id, () => "ok"])), run }, ${more} });`,
      resolveDir: join(import.meta.dirname, "..", "..", "worker"),
    },
    bundle: true,
    outfile: join(dir, "server.js"),
    allowOverwrite: true,
  });
  return check(dir, source, { waits: { text: "wait" } });
}

describe.concurrent("the kit's check of runs at the same time", () => {
  it("passes runs that keep their state apart, and those that wait for their turn, with what that costs", async () => {
    const options = { waits: { text: "wait" } };
    const apart = await together("nothing", "ask", options);
    expect(apart).toEqual({ check: "server:js: runs together", ok: true });
    const queued = await together("queued", "ask", options);
    expect(queued).toMatchObject({ ok: true });
    expect(queued?.message).toMatch(/^the runs go in turn.*`sideBySide`/);
  });

  it("passes a worker on `serve()` that shares a state, until its author says that it does not (D184)", async () => {
    expect(await served("")).toMatchObject({ ok: true });
    const said = await served('sideBySide: ["run"]');
    expect(said).toMatchObject({ ok: false });
    expect(said?.message).toContain("`sideBySide` does not name");
  });

  it("says that it proved nothing where no run waits, and how the author can", async () => {
    const found = await together("printer", "world");
    expect(found).toMatchObject({ ok: true });
    expect(found?.message).toMatch(
      /^not proved: no example waits.*the option `waits`.*a line of input$/,
    );
  });

  it("fails one place for who prints, with both documents, the output and what was mixed", async () => {
    // The example alone shows it, with no program named.
    const found = await together("printer", "wait");
    expect(found).toMatchObject({ ok: false });
    expect(found?.message).toMatch(
      /^run on first, sent together with run on a copy of first: it did not give "waited", which came with run on a copy of first\./,
    );
    expect(found?.message).toContain("Keep that state for each run, or begin a run when");
  });

  it("counts a number as another run's where both give theirs each time alone, and no time that agrees by chance", async () => {
    const mixed = await together("text", "wait 1", { waits: { text: "wait 2" } });
    expect(mixed).toMatchObject({ ok: false });
    expect(mixed?.message).toContain('it gave "ran wait 2" more than alone, as run on');
    expect(await together("clock", "wait", { waits: { text: "wait B" } })).toMatchObject({
      ok: true,
    });
  });

  it("says with a worker's own words why it ended, beside another run or at one alone", async () => {
    const beside = await together("end", "wait");
    expect(beside?.ok).toBe(false);
    expect(beside?.message).toContain(
      "it failed (worker server: two at once), alone it ended with",
    );
    // No two runs are mixed there: no advice on that.
    expect(await together("nothing", "wait", { waits: { text: "break" } })).toMatchObject({
      ok: false,
      message: "worker server: one alone",
    });
    // Each run gave what it gives alone; the worker ended after the last.
    expect(await together("close", "world")).toMatchObject({
      ok: false,
      message: "worker server: two open",
    });
    expect(await together("leave", "world")).toMatchObject({
      ok: false,
      message: "worker server: it ended",
    });
    // Its end hides no fault of mixed runs, also where no other run gives the text it has too much.
    const both = await together("shutdown", "wait");
    expect(both?.message).toContain('it gave "beside" more than alone');
    expect(both?.message).toContain("Also worker server: boom at shutdown");
  });

  it("fails a line of input that reaches another run", async () => {
    const found = await together("reader", "ask");
    expect(found?.ok).toBe(false);
    expect(found?.message).toContain("which came with run on first (its reader types 21, 22)");
  });

  it("fails a stop that ends another run", async () => {
    const found = await together("stop", "wait");
    expect(found?.ok).toBe(false);
    expect(found?.message).toContain("it failed (stopped), alone it ended with status ok");
  });
});
