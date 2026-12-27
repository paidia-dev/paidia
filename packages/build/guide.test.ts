import { execFile, spawn } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import { expect, it } from "vitest";
import { checkPackage, startPackage } from "../conformance/index.ts";
import { validateItems } from "../protocol/public.ts";

const root = join(import.meta.dirname, "..", "..");
const example = join(root, "tests", "native");
const read = (...path: string[]) => readFile(join(...path), "utf8");

/** The code blocks of the part of a page under `heading`, up to the next heading as high: each language and text. */
async function blocks(heading: string, page = "guide.md"): Promise<[string, string][]> {
  const guide = `\n${await read(root, "docs", page)}`;
  const level = /^#+/.exec(heading)?.[0] as string;
  const [, under = ""] = guide.split(`\n${heading}\n`);
  const part = under.split(new RegExp(`\n#{1,${level.length}} (?=[^\n]*\n\n)`))[0] as string;
  return [...part.matchAll(/^```(\w*)\n(.*?)^```$/gms)].map((m) => [
    m[1] as string,
    m[2] as string,
  ]);
}

it("shows the files that checks.native-exec and native-worker build, and runs every other block", async () => {
  const parts = [
    "### Commands: `exec`",
    "### A worker of your own: `command`",
    "### Without `mkLanguage`",
  ];
  const [exec, worker, nix, entries, commands, ...more] = (
    await Promise.all(parts.map((heading) => blocks(heading)))
  ).flat();
  expect(more).toEqual([]);
  expect(exec).toEqual(["nix", await read(example, "exec.nix")]);
  expect(worker).toEqual(["js", await read(example, "worker.js")]);
  expect(nix).toEqual(["nix", await read(example, "worker.nix")]);
  const [, checked] = (await blocks("### A language's own checks")).filter(([l]) => l !== "sh");
  expect(checked).toEqual(["js", await read(example, "check.mjs")]);

  // The commands on the entries, with this repository's `paidia` and the example's tool in the places they name.
  const dir = await mkdtemp(join(tmpdir(), "guide-"));
  await cp(join(example, "playground"), join(dir, "playground"), { recursive: true });
  const tool = `#!${process.execPath}\n${await read(example, "mytool.cjs")}`;
  await writeFile(join(dir, "mytool"), tool, { mode: 0o755 });
  const paidia = [process.execPath, join(import.meta.dirname, "cli.ts")];
  const [json, sh] = [entries, commands].map((block) => block?.[1] ?? "") as [string, string];
  const here = json
    .replace('"/usr/bin/paidia"', paidia.map((a) => JSON.stringify(a)).join(","))
    .replaceAll("/opt/my-language", dir);
  await writeFile(join(dir, "entries.json"), here);
  const run = promisify(execFile);
  const lines = sh.trim().split("\n");
  expect(lines).toHaveLength(3);
  for (const line of lines) {
    const [name, ...args] = line.split(" ");
    expect(name).toBe("paidia");
    await run(process.execPath, [paidia[1] as string, ...args], { cwd: dir });
  }

  const check = join(dir, "check.mjs");
  const url = (...path: string[]) => pathToFileURL(join(root, "packages", ...path)).href;
  const text = (checked?.[1] ?? "")
    .replace("@paidia/core/conformance", url("conformance", "index.ts"))
    .replace("@paidia/remote/testing", url("remote", "testing.ts"));
  await writeFile(check, text);
  await run(process.execPath, [check, "built", "engines"], { cwd: dir });
}, 60_000);

it("shows a worker whose other runs go on where the tool writes no step, and locks its directory", async () => {
  const dir = await mkdtemp(join(tmpdir(), "guide-"));
  const tool = `#!${process.execPath}
    const fs = require("node:fs");
    fs.mkdirSync("locked");
    fs.writeFileSync("locked/file", "");
    fs.chmodSync("locked", 0o500);
    fs.writeSync(3, 'x\\n{"line":0,"sum":1}\\n');`;
  await writeFile(join(dir, "tool"), tool, { mode: 0o755 });
  const url = pathToFileURL(join(root, "packages", "worker", "index.ts")).href;
  const code = (await read(example, "worker.js")).replace("@paidia/worker", url);
  await writeFile(join(dir, "worker.mjs"), code);
  const worker = spawn(process.execPath, [join(dir, "worker.mjs"), join(dir, "tool")], {
    env: { PAIDIA_WORK: dir },
    stdio: ["pipe", "pipe", "inherit"],
  });
  let said = "";
  worker.stdout.setEncoding("utf8").on("data", (text: string) => {
    said += text;
  });
  const ended = new Promise((resolve) => worker.once("close", resolve));
  const textDocument = { uri: "playground:///main.src" };
  const send = (message: object) => {
    const text = JSON.stringify({ jsonrpc: "2.0", ...message });
    worker.stdin.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  };
  send({ id: 1, method: "initialize", params: {} });
  const document = { ...textDocument, languageId: "x", version: 1, text: "1" };
  send({ method: "textDocument/didOpen", params: { textDocument: document } });
  try {
    for (const id of [2, 3]) {
      send({
        id,
        method: "playground/produce",
        params: { output: "run", trigger: "run", textDocument },
      });
      await expect
        .poll(() => said, { timeout: 10_000 })
        .toMatch(new RegExp(`"id":${id},"result":\\{"status":"ok","items":\\[[^]*sum = 1`));
    }
  } finally {
    worker.stdin.end();
    worker.kill();
    await ended;
    // The worker leaves what the tool locked, if it came so far, and nobody could remove the test's directory.
    for (const run of await readdir(dir))
      if (run.startsWith("run-")) await chmod(join(dir, run, "locked"), 0o700).catch(() => {});
  }
}, 30_000);

const SMALL = "### A small language, whole";

/** Bundles a server as the text of one classic script. */
async function bundled(server: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "guide-"));
  await writeFile(join(dir, "server.ts"), server);
  await build({
    configFile: false,
    logLevel: "warn",
    resolve: {
      alias: {
        "@paidia/worker": join(root, "packages", "worker", "index.ts"),
        "@paidia/protocol": join(root, "packages", "protocol", "public.ts"),
      },
    },
    build: {
      outDir: join(dir, "bundle"),
      target: "es2022",
      lib: {
        entry: join(dir, "server.ts"),
        formats: ["iife"],
        name: "server",
        fileName: () => "server.js",
      },
    },
  });
  return read(dir, "bundle", "server.js");
}

/** Builds a package from its files, after the commands that write more of them, and gives its directory. */
async function packaged(files: Record<string, string | Uint8Array>, commands = "") {
  const dir = await mkdtemp(join(tmpdir(), "guide-"));
  const at = join(dir, "build");
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(at, file)), { recursive: true });
    await writeFile(join(at, file), content);
  }
  const run = promisify(execFile);
  await run("sh", ["-ec", commands], { cwd: dir });
  const cli = join(import.meta.dirname, "cli.ts");
  await run(process.execPath, [cli, "package", at, join(dir, "dist")]);
  return join(dir, "dist");
}

/** What the kit finds wrong with a package. */
async function faults(dir: string, options: object) {
  const findings = await checkPackage(dir, options);
  expect(findings.length).toBeGreaterThan(0);
  return findings.filter((finding) => !finding.ok);
}

it("shows a small language whole, whose two servers the kit passes", async () => {
  const [source, server, grammar, tree, examples, commands, ...more] = await blocks(SMALL);
  const languages = [source, server, grammar, tree, examples, commands].map((block) => block?.[0]);
  expect(languages).toEqual(["json", "ts", "json", "", "sh", "sh"]);
  expect(more).toEqual([]);
  const [byHand] = await blocks("## A whole exchange", "protocol.md");
  expect(byHand?.[0]).toBe("js");

  const servers = { library: await bundled(server?.[1] ?? ""), byHand: byHand?.[1] ?? "" };
  for (const [name, text] of Object.entries(servers)) {
    const files = {
      "source.json": source?.[1] ?? "",
      "sums.tmLanguage.json": grammar?.[1] ?? "",
      "server.js": text,
    };
    const options = { diagnostic: { text: "3 + x" }, invalid: { text: "3 + x" } };
    expect(await faults(await packaged(files, examples?.[1]), options), name).toEqual([]);
  }
}, 60_000);

/**
 * A program that writes each line that it reads, for "A program in WebAssembly":
 *
 *   (import "env" "read_line" (func (param i32 i32) (result i32)))
 *   (import "env" "write" (func (param i32 i32)))
 *   (memory (export "memory") 1)
 *   (func (export "main") (local i32)
 *     (loop
 *       (local.set 0 (call 0 (i32.const 0) (i32.const 1024)))
 *       (if (i32.ge_s (local.get 0) (i32.const 0))
 *         (then (call 1 (i32.const 0) (local.get 0)) (br 1)))))
 */
const echo = Uint8Array.from([
  ...[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00],
  ...[0x01, 0x0f, 0x03, 0x60, 2, 0x7f, 0x7f, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 0, 0x60, 0, 0],
  ...[0x02, 0x1d, 0x02, 3, ...Buffer.from("env"), 9, ...Buffer.from("read_line"), 0, 0],
  ...[3, ...Buffer.from("env"), 5, ...Buffer.from("write"), 0, 1],
  ...[0x03, 0x02, 0x01, 0x02, 0x05, 0x03, 0x01, 0x00, 0x01],
  ...[0x07, 0x11, 0x02, 6, ...Buffer.from("memory"), 2, 0, 4, ...Buffer.from("main"), 0, 2],
  ...[0x0a, 0x22, 0x01, 0x20, 0x01, 0x01, 0x7f, 0x03, 0x40],
  ...[0x41, 0x00, 0x41, 0x80, 0x08, 0x10, 0x00, 0x21, 0x00],
  ...[0x20, 0x00, 0x41, 0x00, 0x4e, 0x04, 0x40, 0x41, 0x00, 0x20, 0x00, 0x10, 0x01],
  ...[0x0c, 0x01, 0x0b, 0x0b, 0x0b],
]);

/** Each section with a server: its example's files, and the kit's options where the section shows none. */
const SERVERS: [string, Record<string, string | Uint8Array>, object?][] = [
  [
    "### Answer the editor",
    { "examples/two.sums": "x = 1\n", "examples/two.expected": "x = 1\n" },
    {
      definition: {
        text: "x = 1\ny = x",
        line: 1,
        character: 4,
        target: { line: 0, character: 0 },
      },
    },
  ],
  [
    "### Input and options before Run",
    {
      "examples/greeting.txt": "Hello $1, you wrote $input",
      "examples/greeting.in": "hi\n",
      "examples/greeting.expected": "Hello Ada, you wrote hi\n",
    },
  ],
  [
    "#### An interpreter in JavaScript",
    { "examples/name.txt": "Name?\n", "examples/name.expected": "Name? Ada\n" },
    { input: ["Ada"] },
  ],
  [
    "#### A program in WebAssembly",
    {
      "program.wasm": echo,
      "examples/echo.txt": "echo",
      "examples/echo.in": "one\ntwo\n",
      "examples/echo.expected": "onetwo",
    },
  ],
  [
    "### Files beside the code",
    {
      "examples/letter.txt": "include parts/greeting.txt\nBye.\n",
      "examples/greeting.txt": "Hello!\n",
      "examples/letter.expected": "Hello!\nBye.\n",
    },
  ],
  ["### Sessions", { "examples/name.txt": "x = 2\nx\n", "examples/name.expected": "2\n" }],
  ["### Tests", { "examples/answer.txt": "x = 2\n", "examples/answer.tests": "x = 2\n" }],
  ["### Images", { "examples/bars.txt": "30 80 50\n" }],
  [
    "### Stepping and goals",
    {
      "examples/proof.txt": "assume h : A.\nshow A.\n",
      "examples/proof.expected": "====\nA\n",
    },
  ],
];

it.each(SERVERS)(
  "shows in %s a server that the kit passes",
  async (heading, example, options) => {
    const [[, sums] = [], , [, grammar = ""] = []] = await blocks(SMALL);
    const shown = await blocks(heading);
    const [source = "{}", kit = "{}"] = shown
      .filter(([language]) => language === "json")
      .map((b) => b[1]);
    const server = shown.find(([language]) => language === "ts")?.[1] ?? "";
    const manifest = { ...JSON.parse(sums ?? ""), ...JSON.parse(source) };
    if (source === "{}") manifest.examples.length = 1;
    const files = {
      "source.json": JSON.stringify(manifest),
      "sums.tmLanguage.json": grammar,
      "server.js": await bundled(server),
      ...example,
    };
    const dir = await packaged(files);
    expect(await faults(dir, { ...JSON.parse(kit), ...options })).toEqual([]);

    if (heading === "#### An interpreter in JavaScript")
      // The kit types a line whether the variant declares `input` or not; a page asks its reader only then.
      expect(manifest.workers[0].variants[0].features).toEqual(["input"]);
    if (heading === "### Sessions") {
      const pkg = await startPackage(dir);
      try {
        await pkg.run("x = 2", { session: "one" });
        expect((await pkg.run("x", { session: "one" })).stdout).toBe("2\n");
        expect((await pkg.run("x", { session: "two" })).stdout).toBe("x is not defined\n");
      } finally {
        await pkg.close();
      }
    }
  },
  60_000,
);

it("shows items that a page takes", async () => {
  for (const heading of ["#### Items to copy", "### Formulas", "### Web pages"]) {
    const shown = await blocks(heading);
    expect(shown.length).toBeGreaterThan(0);
    for (const [, items] of shown)
      expect(validateItems(JSON.parse(items)).errors, items).toEqual([]);
  }
  const code = (await blocks("### Images"))[2]?.[1] ?? "";
  const item = runInNewContext(`${stripTypeScriptTypes(code)}; png(bytes, "A plot")`, {
    bytes: Buffer.from("89504e470d0a1a0a", "hex"),
    btoa,
  });
  expect(validateItems(JSON.parse(JSON.stringify([item]))).errors).toEqual([]);
});

it("shows the messages that the protocol's worker answers", async () => {
  const [code, ...exchange] = await blocks("## A whole exchange", "protocol.md");
  const lines = exchange.flatMap(([, text]) => text.trimEnd().split("\n"));
  expect(lines.filter((line) => line.startsWith("→"))).not.toEqual([]);
  let listener: (event: { data: string }) => void = () => {};
  const said: string[] = [];
  runInNewContext(code?.[1] ?? "", {
    self: {
      postMessage: (text: string) => said.push(`← ${text}`),
      addEventListener: (_: string, listen: typeof listener) => {
        listener = listen;
      },
    },
  });
  for (const line of lines) {
    if (!line.startsWith("→ ")) continue;
    said.push(line);
    listener({ data: line.slice(2) });
  }
  expect(said).toEqual(lines);
});
