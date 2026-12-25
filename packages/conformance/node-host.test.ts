/** The world of a package's worker under Node.js, where it must be as a browser's (docs/protocol.md §3.1). */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { MAX_FAILURE } from "../frame/failure.ts";
import type { Variant } from "../protocol/index.ts";
import { startNodeWorker } from "./node-host.ts";

/** Runs what it is sent, and says what comes of it; it takes an error that says so. */
const WORKER = `
for (const type of ["error", "unhandledrejection"])
  self.addEventListener(type, (event) => {
    const error = type === "error" ? event.error : event.reason;
    if (error.message.startsWith("taken")) event.preventDefault();
    postMessage(type + ": " + error.message);
  });
self.onmessage = async ({ data }) => {
  try {
    postMessage(String(await new Function("return " + data)()));
  } catch (error) {
    postMessage(String(error));
  }
};`;

async function started() {
  const dir = await mkdtemp(join(tmpdir(), "node-world-"));
  // The shortest module there is.
  const wasm = Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  const files = { "w.js": WORKER, "empty.wasm": wasm, "empty.txt": wasm };
  for (const [path, content] of Object.entries(files)) await writeFile(join(dir, path), content);
  const worker = startNodeWorker(dir, {
    runtime: "js",
    entry: "w.js",
    files: Object.keys(files).map((path) => ({ path })),
    policy: "eval",
  } as unknown as Variant);
  await worker.ready;
  const heard: string[] = [];
  worker.channel.subscribe((message) => void heard.push(message));
  const says = (code: string, words: unknown) => {
    heard.length = 0;
    worker.channel.send(code);
    return expect.poll(() => heard).toContainEqual(words);
  };
  return { worker, says };
}

it("has what a worker of the sandbox frame has, and not what it lacks", async () => {
  const { worker, says } = await started();
  await says(
    "[typeof process, typeof crypto.subtle, location.href]",
    "undefined,undefined,blob:null/worker",
  );
  for (const compile of ["compileStreaming", "instantiateStreaming"]) {
    await says(`WebAssembly.${compile}(fetch("empty.wasm")).then(() => "compiled")`, "compiled");
    await says(`WebAssembly.${compile}(fetch("empty.txt"))`, expect.stringContaining("TypeError"));
  }
  await worker.terminate();
});

it("says nothing of Node's own loader, and passes on any other warning", async () => {
  const written = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  const { worker, says } = await started();
  await says(
    `(async () => {
      const vm = self.playground.node.getBuiltinModule("node:vm");
      const loader = vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER;
      const options = { importModuleDynamically: loader };
      const os = await new vm.Script("import('node:os')", options).runInThisContext();
      self.playground.node.getBuiltinModule("node:process").emitWarning("another");
      return typeof os.cpus;
    })()`,
    "function",
  );
  const said = () => written.mock.calls.map(([text]) => String(text)).join("");
  await expect.poll(said).toContain("Warning: another");
  expect(said()).not.toContain("ExperimentalWarning");
  await worker.terminate();
  written.mockRestore();
});

it("says why it ended also of an error with a stack that is no string, or that throws when it is read, and cuts it (D233)", async () => {
  const thrown = (error: string) => `void setTimeout(() => { throw ${error}; })`;
  for (const [error, message] of [
    ['Object.assign(new Error("odd"), { stack: 5 })', "Error: odd"],
    ['({ message: "", toString() { throw new Error("no words"); } })', "the worker failed"],
    ['new Error("x".repeat(5_000_000))', `Error: ${"x".repeat(MAX_FAILURE - 7)}`],
  ] as const) {
    const { worker } = await started();
    worker.channel.send(thrown(error));
    const why = await worker.exited;
    expect(why?.message).toBe(message);
    expect(why?.stack?.length).toBeLessThanOrEqual(2 * MAX_FAILURE + 1);
  }
});

it("tells the worker of an error or a rejection nothing caught, and ends with one it leaves", async () => {
  const throws = (message: string) => `void setTimeout(() => { throw new Error("${message}"); })`;
  const rejects = (message: string) => `void Promise.reject(new Error("${message}"))`;
  for (const [type, fails] of [
    ["error", throws],
    ["unhandledrejection", rejects],
  ] as const) {
    const { worker, says } = await started();
    await says(fails("taken"), `${type}: taken`);
    // It goes on.
    await says("1 + 1", "2");
    await says(fails("left"), `${type}: left`);
    // What it says and its stack, apart (D233).
    expect(await worker.exited).toMatchObject({
      message: "Error: left",
      stack: expect.stringMatching(/^Error: left\n +at /),
    });
  }
});
