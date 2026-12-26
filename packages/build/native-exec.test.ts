// SPDX-License-Identifier: MIT OR Apache-2.0
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { serve } from "../worker/index.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { parseCommand } from "./cli-table.ts";
import { execConfig, execServer, parseDiagnostics } from "./native-exec.ts";
import { WORKER_EXEC } from "./worker-commands.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");
const node = process.execPath;
const home = process.env["HOME"];
const js = (code: string) => JSON.stringify([node, "-e", code]);

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON, read by path.
type Json = any;

/** The configuration `worker exec` reads from a command line. */
const parseExecArgs = (args: string[]) => ({
  config: execConfig(parseCommand(WORKER_EXEC, args).values),
});

describe("parseExecArgs", () => {
  it("reads steps as JSON argv and marks the diagnostics steps", () => {
    const { config } = parseExecArgs([
      "dir",
      "w",
      "--file",
      "main.c",
      "--step",
      'build=["cc","{file}"]',
      "--step",
      'run=["./a.out"]',
      "--diagnostics",
      "build",
    ]);
    expect(config).toEqual({
      file: "main.c",
      steps: [
        { name: "build", argv: ["cc", "{file}"], diagnostics: true },
        { name: "run", argv: ["./a.out"] },
      ],
    });
  });

  it("refuses a path as the file, a step that is not an argv, and a step named twice", () => {
    const base = ["dir", "w", "--step", 'run=["x"]'];
    expect(() => parseExecArgs([...base, "--file", "../x"])).toThrow(/no path/);
    expect(() => parseExecArgs(["dir", "w", "--file", "f", "--step", "run=cc"])).toThrow(
      /JSON array/,
    );
    expect(() => parseExecArgs([...base, "--step", 'run=["y"]', "--file", "f"])).toThrow(
      /share a name/,
    );
  });
});

describe("worker exec as a program", () => {
  it("exits 0 with nothing on stderr when its standard input ends", async () => {
    const dir = await mkdtemp(join(tmpdir(), "exec-pkg-"));
    await cp(echo, dir, { recursive: true });
    await assemble(
      dir,
      JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource,
    );
    const child = spawn(
      node,
      [
        join(import.meta.dirname, "cli.ts"),
        "worker",
        "exec",
        dir,
        "server",
        "--file",
        "main.txt",
        "--step",
        'run=["true"]',
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
        env: { ...process.env, PAIDIA_WORK: await mkdtemp(join(tmpdir(), "exec-work-")) },
      },
    );
    let stderr = "";
    child.stderr.on("data", (c: Uint8Array) => {
      stderr += String(c);
    });
    const [code] = (await once(child, "exit")) as [number | null];
    expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
  });
});

describe("parseDiagnostics", () => {
  it("takes the lines that name the document, with their severity and place", () => {
    const text = "int main() {\n  oops;\n}\n";
    expect(
      parseDiagnostics(
        "./main.c:2:3: error: 'oops' undeclared\ntool: main.c:2: bare message\nother.h:1:1: error: elsewhere\nmain.c:1: warning: whole line\nplain text\n",
        "main.c",
        text,
      ),
    ).toEqual([
      {
        range: { start: { line: 1, character: 2 }, end: { line: 1, character: 3 } },
        severity: 1,
        message: "'oops' undeclared",
        source: "exec",
      },
      {
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 7 } },
        severity: 1,
        message: "bare message",
        source: "exec",
      },
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 12 } },
        severity: 2,
        message: "whole line",
        source: "exec",
      },
    ]);
  });
});

type Message = Record<string, Json>;

/** The exec worker on the echo package's outputs, driven in process. */
async function start(steps: string[], extra: string[] = []) {
  const dir = await mkdtemp(join(tmpdir(), "exec-pkg-"));
  await cp(echo, dir, { recursive: true });
  await assemble(
    dir,
    JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource,
  );
  const work = await mkdtemp(join(tmpdir(), "exec-work-"));
  process.env["PAIDIA_WORK"] = work;
  // As in a jail.
  process.env["HOME"] = work;
  const { config } = parseExecArgs([
    dir,
    "server",
    "--file",
    "main.txt",
    ...steps.flatMap((s) => ["--step", s]),
    ...extra,
  ]);
  const out: Message[] = [];
  let receive: (text: string) => void = () => {};
  serve(await execServer(dir, "server", config), {
    post: (m) => out.push(JSON.parse(m)),
    listen: (h) => {
      receive = h;
    },
  });
  const send = (message: object) => receive(JSON.stringify(message));
  const uri = "playground:///t/main.txt";
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  const produce = (id: number, params: object = {}) =>
    send({
      jsonrpc: "2.0",
      id,
      method: "playground/produce",
      params: { output: "run", trigger: "run", textDocument: { uri }, ...params },
    });
  const open = (text: string) =>
    send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "x", version: 1, text } },
    });
  const answer = async (id: number): Promise<Message> => {
    for (let i = 0; i < 400; i++) {
      const found = out.find((m) => m["id"] === id);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("no answer");
  };
  const items = (): Message[] =>
    out.filter((m) => m["method"] === "playground/items").flatMap((m) => m["params"].items);
  /** All that was printed on a stream. */
  const said = (stream: string): string =>
    items()
      .map((i) => (i["data"]?.stream === stream ? i["data"].text : ""))
      .join("");
  return { send, open, produce, answer, items, said, work };
}

afterEach(() => {
  delete process.env["PAIDIA_WORK"];
  process.env["HOME"] = home;
});

describe("worker exec", () => {
  it("saves the document, runs each step in the working directory and shows the output", async () => {
    const w = await start([
      `build=${js("require('fs').appendFileSync('built','b')")}`,
      `run=${js("process.stdin.pipe(process.stdout); console.error(process.argv.slice(1).join(',')); console.error(...['main.txt', 'built'].map((f) => require('fs').readFileSync(f, 'utf8')))")}`,
    ]);
    w.open("the code");
    w.produce(2, { stdin: "input", argv: ["a", "b"] });
    expect((await w.answer(2))["result"]).toEqual({ status: "ok" });
    expect(w.said("stdout")).toBe("input");
    expect(w.said("stderr")).toBe("a,b\nthe code b\n");
  });

  it("shows each write as it comes, in order, and all that a program wrote before it was stopped", async () => {
    const w = await start([
      `run=${js(`
        const say = (to, text, then) => { to.write(text); setTimeout(then, 20); };
        say(process.stdout, "a", () => say(process.stderr, "b", () => say(process.stdout, "c", () => {})));
        setTimeout(() => {}, 60000);
      `)}`,
    ]);
    w.open("x");
    w.produce(2);
    await expect.poll(() => w.items().map((i) => i["data"].text)).toEqual(["a", "b", "c"]);
    w.send({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 2 } });
    expect((await w.answer(2))["error"]).toMatchObject({ code: -32800 });
  });

  it("shows up to the bound, cuts what crosses it there, and says so", async () => {
    const w = await start(
      [`run=${js("process.stdout.write('é'.repeat(100)); setTimeout(() => {}, 60000)")}`],
      ["--max-output", "21"],
    );
    w.open("x");
    w.produce(2);
    expect((await w.answer(2))["result"]).toEqual({ status: "error" });
    expect(w.said("stdout")).toBe("é".repeat(10));
    expect(w.said("stderr")).toBe("\n[output stopped: over 21 bytes]\n");
  });

  it("gives each run a new directory, and removes it, also one that a program locked", async () => {
    const w = await start([
      `run=${js(`
        const fs = require("fs");
        console.log(fs.readdirSync(".").join(), process.env.HOME === process.cwd());
        fs.mkdirSync("locked");
        fs.writeFileSync("locked/left", "");
        fs.symlinkSync(process.env.PAIDIA_WORK, "locked/link");
        fs.chmodSync("locked", 0o500);
        fs.chmodSync(".", 0o500);
      `)}`,
    ]);
    await writeFile(join(w.work, "kept"), "");
    for (const id of [2, 3]) {
      w.open("x");
      w.produce(id);
      expect((await w.answer(id))["result"]).toEqual({ status: "ok" });
    }
    expect(w.said("stdout")).toBe("main.txt true\n".repeat(2));
    await expect.poll(() => readdir(w.work)).toEqual(["kept"]);
  });

  it("stops at a step that fails and shows its diagnostics", async () => {
    const w = await start(
      [
        `build=${js("console.error('main.txt:1:2: error: broken'); process.exit(1)")}`,
        `run=${js("console.log('ran')")}`,
      ],
      ["--diagnostics", "build"],
    );
    w.open("xyz");
    w.produce(2);
    expect((await w.answer(2))["result"]).toEqual({ status: "error" });
    // A diagnostic is drawn on the code, not repeated as text; no later step ran.
    expect(w.said("stdout") + w.said("stderr")).toBe("");
    const diagnostics = w
      .items()
      .find((i) => i["kind"] === "application/vnd.playground.diagnostics+json");
    expect(diagnostics?.["data"][0]).toMatchObject({
      severity: 1,
      message: "broken",
      range: { start: { line: 0, character: 1 } },
    });
  });

  it("runs side by side, each on its own document", async () => {
    // The first ends only once the second has begun.
    const w = await start([
      `run=${js(`
        const fs = require("fs");
        const me = fs.readFileSync("main.txt", "utf8");
        fs.writeFileSync(process.env.PAIDIA_WORK + "/" + me, "");
        const wait = setInterval(() => {
          if (!["one", "two"].every((f) => fs.existsSync(process.env.PAIDIA_WORK + "/" + f))) return;
          clearInterval(wait);
          process.stdout.write(me + fs.readFileSync("main.txt", "utf8"));
        }, 10);
      `)}`,
    ]);
    for (const [id, text] of [
      [2, "one"],
      [3, "two"],
    ] as const) {
      w.open(text);
      w.produce(id);
    }
    await Promise.all([w.answer(2), w.answer(3)]);
    const texts = w.items().map((i) => i["data"].text);
    expect(texts.sort()).toEqual(["oneone", "twotwo"]);
  });

  it("ends the program when the host cancels the request", async () => {
    const w = await start([`run=${js("setTimeout(() => {}, 60000)")}`]);
    w.open("x");
    w.produce(2);
    await new Promise((r) => setTimeout(r, 300));
    w.send({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 2 } });
    expect((await w.answer(2))["error"]).toMatchObject({ code: -32800 });
  });
});
