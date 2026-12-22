/**
 * The kit's check of runs at the same time (docs/plan.md D183), on the echo fixture: a program whose
 * first line is "wait" prints, waits for a timer and prints again, one that starts with "ask" prints
 * the reader's line, and `mixed` says which state of a run the worker keeps in one place for all.
 */
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "../../build/assemble.ts";
import { checkPackage, type KitOptions } from "../kit.ts";

type Mixed = "nothing" | "queued" | "printer" | "reader" | "stop";

const PROGRAMS = `
var mixed = MIXED, asks = false;
var printer, reader, turn = Promise.resolve(), readers = {}, stops = {};
function program(id, text) {
  function begin() {
    printer = id;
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
  if (m.id === undefined) return;
  if (m.method === undefined) return answered(m);
  if (m.method === "initialize")
    asks = m.params.capabilities.experimental.playground.features.indexOf("input") >= 0;`,
        )
        .replace(
          'if (m.params.output === "run") {',
          `if (m.params.output === "run") {
      if (/^(wait|ask)/.test(text)) return program(m.id, text);`,
        ),
  );
  await assemble(dir, source);
  const findings = await checkPackage(dir, { patienceMs: 5000, ...options });
  const [finding] = findings.filter((f) => f.check.endsWith(": runs together"));
  return finding;
}

describe.concurrent("the kit's check of runs at the same time", () => {
  it("passes runs that keep their state apart or wait for their turn", async () => {
    for (const mixed of ["nothing", "queued"] as const)
      expect(await together(mixed, "ask", { waits: { text: "wait" } })).toEqual({
        check: "server:js: runs together",
        ok: true,
      });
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
