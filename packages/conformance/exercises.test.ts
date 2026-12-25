import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import type { Item } from "../protocol/index.ts";
import { discover } from "./exercise-files.ts";
import { checkExercises } from "./exercises.ts";
import { report } from "./findings.ts";
import { judgeCell, judgeGapTemplate, judgeSolution, judgeTemplate } from "./judge.ts";

const verdicts = (...v: { name: string; ok: boolean; message?: string }[]): Item => ({
  kind: "application/vnd.playground.verdicts+json",
  data: v,
});
const diagnostics = (severity: number, message: string): Item => ({
  kind: "application/vnd.playground.diagnostics+json",
  data: [{ range: {}, severity, message }],
});

describe("discover", () => {
  it("finds cells and exercises, and leaves an exercise's files to it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "exercises-"));
    for (const path of [
      "a.ml",
      "notes.txt",
      "deep/b.ml",
      "ex/setup.ml",
      "ex/template.ml",
      "ex/solution.ml",
      "ex/tests.ml",
      "ex/helper.ml",
      "half/template.ml",
    ]) {
      await mkdir(join(dir, dirname(path)), { recursive: true });
      await writeFile(join(dir, path), "");
    }
    const found = await discover(dir, [".ml"]);
    expect(found.cells).toEqual(["a.ml", "deep/b.ml"]);
    expect(found.exercises.map((e) => e.path)).toEqual(["ex", "half"]);
    expect(found.exercises[0]?.files).toMatchObject({
      setup: "setup.ml",
      template: "template.ml",
      solution: "solution.ml",
      tests: "tests.ml",
    });
    expect(found.exercises[1]?.files["solution"]).toBeUndefined();
  });
});

describe("judging an answer", () => {
  it("accepts a clean cell and names an error or a warning", () => {
    expect(judgeCell({ status: "ok", items: [] })).toBeUndefined();
    expect(judgeCell({ status: "error", items: [diagnostics(1, "boom")] })).toMatch(/boom/);
    expect(judgeCell({ status: "ok", items: [diagnostics(2, "unused")] })).toMatch(/unused/);
    expect(judgeCell({ status: "ok", items: [diagnostics(3, "note")] })).toBeUndefined();
  });

  it("wants a template that compiles and fails every verdict", () => {
    const fails = verdicts({ name: "a", ok: false }, { name: "b", ok: false });
    expect(judgeTemplate({ status: "ok", items: [fails] })).toBeUndefined();
    expect(judgeTemplate({ status: "error", items: [fails, diagnostics(1, "syntax")] })).toMatch(
      /does not compile.*syntax/,
    );
    expect(
      judgeTemplate({
        status: "ok",
        items: [verdicts({ name: "a", ok: true }, { name: "b", ok: false })],
      }),
    ).toMatch(/passes 1 checks.*"a"/);
    expect(judgeTemplate({ status: "ok", items: [] })).toMatch(/no verdict/);
  });

  it("wants a solution that passes every verdict", () => {
    expect(
      judgeSolution({ status: "ok", items: [verdicts({ name: "a", ok: true })] }),
    ).toBeUndefined();
    expect(
      judgeSolution({
        status: "ok",
        items: [verdicts({ name: "a", ok: true }, { name: "b", ok: false, message: "got 1" })],
      }),
    ).toMatch(/fails 1 of 2.*b \(got 1\)/);
    expect(judgeSolution({ status: "ok", items: [] })).toMatch(/no verdict/);
    // A skipped test is neither failed nor passed (D237).
    const skipped = { name: "b", ok: false, skipped: "slow" };
    const one = verdicts({ name: "a", ok: true }, skipped);
    expect(judgeSolution({ status: "ok", items: [one] })).toBeUndefined();
    expect(judgeSolution({ status: "ok", items: [verdicts(skipped)] })).toMatch(/every test was/);
    expect(judgeTemplate({ status: "ok", items: [verdicts(skipped)] })).toMatch(/every test was/);
    expect(
      judgeSolution({
        status: "error",
        items: [verdicts({ name: "a", ok: true }), diagnostics(1, "type")],
      }),
    ).toMatch(/type/);
  });
});

describe("gap exercises, and the document an exercise is run on (D67)", () => {
  it("wants a gap template that runs, even with warnings", () => {
    expect(judgeGapTemplate({ status: "ok", items: [diagnostics(2, "unused")] })).toBeUndefined();
    expect(judgeGapTemplate({ status: "error", items: [diagnostics(1, "syntax")] })).toMatch(
      /does not run.*syntax/,
    );
  });

  /** The echo package; its Run answers `error` unless the expression `run` holds. */
  async function echo(
    run: string,
    edit: (source: ManifestSource) => void = () => {},
  ): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "exercises-"));
    await cp(join(import.meta.dirname, "fixtures", "echo"), dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    edit(source);
    const server = (await readFile(join(dir, "server.js"), "utf8")).replace(
      'result: { status: "ok", items: [{ kind: "text/x-ansi"',
      `result: { status: (${run}) ? "ok" : "error", items: [{ kind: "text/x-ansi"`,
    );
    await writeFile(join(dir, "server.js"), server);
    await assemble(dir, source);
    return dir;
  }

  async function exercises(files: Record<string, string>): Promise<string> {
    const src = await mkdtemp(join(tmpdir(), "exercise-src-"));
    for (const [path, text] of Object.entries(files)) {
      await mkdir(join(src, dirname(path)), { recursive: true });
      await writeFile(join(src, path), text);
    }
    return src;
  }

  it("checks a gap exercise with no tests file: the template runs, the solution runs clean", {
    timeout: 30_000,
  }, async () => {
    const dir = await echo('text.indexOf("BOOM") < 0');
    const ok = await exercises({ "a/template.echo": "gap", "a/solution.echo": "done" });
    const findings = await checkExercises(dir, ok, { mode: "gaps", patienceMs: 5000 });
    expect(report(findings)).not.toContain("FAIL");
    expect(findings.map((f) => f.check)).toEqual([
      "server:js: exercise a: template",
      "server:js: exercise a: solution",
    ]);
    const broken = await exercises({ "a/template.echo": "BOOM", "a/solution.echo": "BOOM" });
    expect(report(await checkExercises(dir, broken, { mode: "gaps", patienceMs: 5000 }))).toMatch(
      /FAIL server:js: exercise a: template: does not run \(status error\)/,
    );
  });

  it("asks the outputs that say they answer tests, else the one named check (D193)", {
    timeout: 30_000,
  }, async () => {
    const src = await exercises({
      "a/template.echo": "gap",
      "a/solution.echo": "done",
      "a/tests.echo": "done",
    });
    const say = async (edit: (source: ManifestSource) => void, options = {}) => {
      const dir = await echo("true", edit);
      return report(await checkExercises(dir, src, { patienceMs: 5000, ...options }));
    };
    const other = (source: ManifestSource, tests: object) => {
      const check = source.outputs.find((o) => o.id === "check") as object;
      delete (check as { tests?: true }).tests;
      source.outputs.push({ ...check, id: "graded", ...tests } as never);
    };
    expect(await say(() => {})).not.toContain("FAIL");
    // The worker gives the output `graded` a table, so no verdict.
    expect(await say((s) => other(s, { tests: true }))).toMatch(/solution: the tests gave no/);
    expect(await say((s) => other(s, {}))).not.toContain("FAIL");
    expect(await say(() => {}, { checkOutput: "lines" })).toMatch(/solution: the tests gave no/);
  });

  it("says what a missing file means for the mode, never guessing it", {
    timeout: 30_000,
  }, async () => {
    const dir = await echo("true");
    const src = await exercises({ "a/template.echo": "gap", "a/solution.echo": "done" });
    expect(report(await checkExercises(dir, src, { patienceMs: 5000 }))).toMatch(
      /FAIL server:js: exercise a: no tests file \(\.echo\), which mode tests needs/,
    );
  });

  it("runs the composed document, closed by the terminator, and is told where the code starts", {
    timeout: 30_000,
  }, async () => {
    // The echo's Run answers ok only for a document of setup, terminator, prelude, terminator,
    // code, told that the code starts at line 4.
    const accepts =
      'contexts[m.params.textDocument.uri].firstLine === 4 && contexts[m.params.textDocument.uri].codeStart === 10 && text === "S\\n;;\\nP\\n;;\\ngap"';
    const dir = await echo(accepts, (source) => {
      (source as { document?: unknown }).document = { terminator: ";;" };
    });
    const src = await exercises({
      "a/setup.echo": "S\n",
      "a/prelude.echo": "P\n",
      "a/template.echo": "gap",
      "a/solution.echo": "gap",
    });
    expect(
      report(await checkExercises(dir, src, { mode: "gaps", patienceMs: 5000 })),
    ).not.toContain("FAIL");
    const plain = await echo(accepts);
    expect(report(await checkExercises(plain, src, { mode: "gaps", patienceMs: 5000 }))).toMatch(
      /FAIL server:js: exercise a: template/,
    );
  });
});

describe("a package with a worker that does not run here", () => {
  const native = { build: "0".repeat(64), startMs: 5000 };

  /** The package in `from` (its source edited), assembled in a directory of its own. */
  async function assembled(from: string, edit: (s: ManifestSource) => ManifestSource) {
    const dir = await mkdtemp(join(tmpdir(), "exercises-"));
    await cp(join(import.meta.dirname, from), dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    await assemble(dir, edit(source));
    return dir;
  }

  it("fails when Run's runs on a remote only (D99), and names the way there", async () => {
    const dir = await assembled("../../templates/native", (s) => ({
      ...s,
      workers: s.workers.map((w) => ({ ...w, remote: native })),
    }));
    expect(report(await checkExercises(dir, join(dir, "examples")))).toMatch(
      /^FAIL variants: no cell or exercise ran: .*--engines <dir>.*--remote <url>/,
    );
  });

  it("fails when this Node.js skips every variant, and names the missing probe, no remote", async () => {
    const dir = await assembled("fixtures/echo", (s) => ({
      ...s,
      workers: s.workers.map((w) => ({
        ...w,
        variants: w.variants.slice(0, 1).map((v) => ({ ...v, probes: ["jspi" as const] })),
      })),
    }));
    const src = await mkdtemp(join(tmpdir(), "exercise-src-"));
    await writeFile(join(src, "a.echo"), "hello");
    // Whether Node.js has JSPI depends on its version: here it has not.
    vi.stubGlobal("WebAssembly", {});
    const found = report(await checkExercises(dir, src)).split("\n");
    vi.unstubAllGlobals();
    expect(found).toEqual([
      "FAIL variants: no cell or exercise ran: every browser variant needs a feature this Node.js lacks (jspi)",
      "ok   variant server:js: skipped: this Node.js lacks jspi",
    ]);
  });

  it("runs the cells when only the language server's runs on a remote", {
    timeout: 30_000,
  }, async () => {
    const dir = await assembled("fixtures/echo", (s) => ({
      ...s,
      workers: [
        ...s.workers.map((w) => ({ ...w, serves: ["outputs" as const] })),
        { id: "native", serves: ["lsp"], variants: [], remote: native },
      ],
    }));
    const src = await mkdtemp(join(tmpdir(), "exercise-src-"));
    await writeFile(join(src, "a.echo"), "hello");
    expect(await checkExercises(dir, src, { patienceMs: 5000 })).toEqual([
      { check: "server:js: cell a.echo", ok: true },
    ]);
  });
});

describe("cells that build on cells (D92)", () => {
  // The echo's Run answers ok for a document with "use" only when "lib" comes before it.
  const accepts =
    'text.indexOf("use") < 0 || (text.indexOf("lib") >= 0 && text.indexOf("lib") < text.indexOf("use"))';

  async function run(files: Record<string, string>, mode: "tests" | "gaps" = "gaps") {
    const dir = await mkdtemp(join(tmpdir(), "exercises-"));
    await cp(join(import.meta.dirname, "fixtures", "echo"), dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const server = (await readFile(join(dir, "server.js"), "utf8")).replace(
      'result: { status: "ok", items: [{ kind: "text/x-ansi"',
      `result: { status: (${accepts}) ? "ok" : "error", items: [{ kind: "text/x-ansi"`,
    );
    await writeFile(join(dir, "server.js"), server);
    await assemble(dir, source);
    const src = await mkdtemp(join(tmpdir(), "exercise-src-"));
    for (const [path, text] of Object.entries(files)) {
      await mkdir(join(src, dirname(path)), { recursive: true });
      await writeFile(join(src, path), text);
    }
    return report(await checkExercises(dir, src, { mode, patienceMs: 5000 }));
  }

  it("composes a cell after the cells its depends-on file lists, and an exercise too", {
    timeout: 30_000,
  }, async () => {
    const files = {
      "lib.echo": "lib",
      "use.echo": "use",
      "use.echo.depends-on": "lib.echo\n",
      "ex/template.echo": "use",
      "ex/solution.echo": "use",
      "ex/depends-on": "lib.echo",
    };
    expect(await run(files)).not.toContain("FAIL");
    // Without the file, the cell's document has no "lib" before "use".
    const { "use.echo.depends-on": _, ...without } = files;
    expect(await run(without)).toMatch(/FAIL server:js: cell use\.echo/);
  });

  it("fails a check on a cycle or a path that is no cell", { timeout: 30_000 }, async () => {
    const out = await run({
      "a.echo": "a",
      "a.echo.depends-on": "b.echo",
      "b.echo": "b",
      "b.echo.depends-on": "a.echo",
      "c.echo": "c",
      "c.echo.depends-on": "nope.echo",
    });
    expect(out).toMatch(/FAIL server:js: cell a\.echo: cells depend on each other/);
    expect(out).toMatch(/FAIL server:js: cell c\.echo: this one depends on "nope\.echo"/);
  });
});
