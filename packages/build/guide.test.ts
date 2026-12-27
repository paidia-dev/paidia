import { execFile, spawn } from "node:child_process";
import { chmod, cp, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..");
const example = join(root, "tests", "native");
const read = (...path: string[]) => readFile(join(...path), "utf8");

/** The code blocks of the part of docs/guide.md under `heading`, up to the next heading as high: each language and text. */
async function blocks(heading: string): Promise<[string, string][]> {
  const guide = `\n${await read(root, "docs", "guide.md")}`;
  const level = /^#+/.exec(heading)?.[0] as string;
  const [, under = ""] = guide.split(`\n${heading}\n`);
  const part = under.split(new RegExp(`\n#{1,${level.length}} (?=[^\n]*\n\n)`))[0] as string;
  return [...part.matchAll(/^```(\w+)\n(.*?)^```$/gms)].map((m) => [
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
