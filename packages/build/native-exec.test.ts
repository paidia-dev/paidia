// SPDX-License-Identifier: MIT OR Apache-2.0
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { serve, type TextDocument } from "../worker/index.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { parseCommand } from "./cli-table.ts";
import { execConfig, execServer, readDiagnostics } from "./native-exec.ts";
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
      "--diagnostics",
      "run=utf-16",
    ]);
    expect(config).toEqual({
      file: "main.c",
      steps: [
        { name: "build", argv: ["cc", "{file}"], diagnostics: "utf-8" },
        { name: "run", argv: ["./a.out"], diagnostics: "utf-16" },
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
    const columns = [...base, "--file", "f", "--diagnostics", "run=utf-32"];
    expect(() => parseExecArgs(columns)).toThrow(/utf-8 or utf-16/);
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

describe("readDiagnostics", () => {
  const document = (text: string, files: { name: string; text: string }[] = []) => ({
    ...{ uri: "", languageId: "", version: 1, files },
    ...{ text, firstLine: 0, codeStart: 0, codeEnd: text.length },
  });
  /** Each diagnostic as `severity line:from-to message`, then the lines left as text. */
  const read = (output: string, its: TextDocument, unit: "utf-8" | "utf-16" = "utf-8") => {
    const lines = output.split("\n").map((text) => ({ stream: "stderr" as const, text }));
    const read = readDiagnostics(lines, its, { here: "/w/run-1", file: "main.c", unit });
    return [
      ...read.diagnostics.map(
        ({ severity, message, range: { start, end } }) =>
          `${severity} ${start.line}:${start.character}-${end.character} ${message}`,
      ),
      ...read.rest.map(({ text }) => text),
    ];
  };

  it("takes the lines that name the document, with their severity and place", () => {
    const printed = [
      "./main.c:2:3: error: 'oops' undeclared",
      "tool: main.c:2: bare message",
      "/w/run-1/main.c:1: warning: whole line",
      "main.c:9:1: error: at the end",
      "other.h:1:1: error: elsewhere",
      "/usr/main.c:1:1: error: of another place",
    ];
    expect(read(printed.join("\n"), document("int main() {\n  oops;\n}"))).toEqual([
      "1 1:2-6 'oops' undeclared",
      "1 1:0-7 bare message",
      "2 0:0-12 whole line",
      "1 2:0-1 at the end",
      ...printed.slice(4),
    ]);
  });

  it("reads a column in the tool's unit, and marks the whole line for one behind its end", () => {
    const its = document('\tint x = "é" + y;');
    expect(read("main.c:1:17: error: y", its)).toEqual(["1 0:15-16 y"]);
    expect(read("main.c:1:16: error: y", its, "utf-16")).toEqual(["1 0:15-16 y"]);
    for (const unit of ["utf-8", "utf-16"] as const)
      expect(read("main.c:1:23: error: y", its, unit)).toEqual(["1 0:0-17 y"]);
  });

  it("reports a file beside the code where the code names it, never at its own line", () => {
    const files = ["lib/main.c", "b.h"].map((name) => ({ name, text: "" }));
    const its = document('int a;\n#include "b.h"\nint c;', files);
    const printed = "lib/main.c:3:1: error: x\nb.h:2: warning: y\nb.h:2:1: note: z";
    expect(read(printed, its)).toEqual([
      "1 0:0-6 lib/main.c:3:1: x",
      "2 1:10-13 b.h:2: y",
      "b.h:2:1: note: z",
    ]);
  });

  it("takes time by the length of what was printed and of the code, not by their product", () => {
    const most = 256 * 1024;
    const long = "int x;\n".repeat(28_000);
    const began = performance.now();
    read(`a:1:${" ".repeat(most)}x\rx`, document("x"));
    expect(read("main.c:9:\n".repeat(most / 10), document(long))[0]).toBe("1 8:0-6 ");
    const beside = document(long, [{ name: "b.h", text: "" }]);
    read("b.h:9:\n".repeat(most / 7), beside);
    read("main.c:1:199999:\n".repeat(most / 17), document("é".repeat(200_000)));
    // One word of marks, which are looked up one by one.
    const marks = document("\u0301".repeat(most));
    expect(read("main.c:1:1:\n".repeat(1000), marks)[0]).toBe("1 0:0-256 ");
    expect(performance.now() - began).toBeLessThan(5000);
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
  const open = (text: string, files?: { name: string; text: string }[]) => {
    if (files)
      send({
        jsonrpc: "2.0",
        method: "playground/documentContext",
        params: {
          textDocument: { uri, version: 1 },
          ...{ firstLine: 0, codeStart: 0, afterLength: 0, files },
        },
      });
    send({
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: { textDocument: { uri, languageId: "x", version: 1, text } },
    });
  };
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

  it("lays the files beside the code there, and takes none in place of the code", async () => {
    const w = await start([
      `run=${js("const fs = require('fs'); console.log(fs.readFileSync('lib/a.txt') + fs.readFileSync('main.txt', 'utf8'))")}`,
    ]);
    w.open("code", [
      { name: "lib/a.txt", text: "a " },
      { name: "lib/b.txt", text: "" },
    ]);
    w.produce(2);
    expect((await w.answer(2))["result"]).toEqual({ status: "ok" });
    expect(w.said("stdout")).toBe("a code\n");
    w.open("code", [{ name: "./main.txt", text: "other" }]);
    w.produce(3);
    expect((await w.answer(3))["error"].message).toMatch(/^main\.txt: a file beside the code/);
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
