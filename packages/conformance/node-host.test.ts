/** The world of a package's worker under Node.js, where it must be as a browser's (docs/protocol.md §3.1). */
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { MAX_FAILURE } from "../frame/failure.ts";
import type { Variant } from "../protocol/index.ts";
import { startNodeWorker } from "./node-host.ts";

/** The environment that each thread was started with, and the threads. */
const environments = vi.hoisted((): unknown[] => []);
const threads = vi.hoisted((): import("node:worker_threads").Worker[] => []);
vi.mock("node:worker_threads", async (original) => {
  const node = await original<typeof import("node:worker_threads")>();
  class Worker extends node.Worker {
    constructor(...[file, options]: ConstructorParameters<typeof node.Worker>) {
      super(file, options);
      environments.push(options?.env);
      threads.push(this);
    }
  }
  return { ...node, Worker };
});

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

async function started(requires: Variant["requires"] = []) {
  const dir = await mkdtemp(join(tmpdir(), "node-world-"));
  // The shortest module there is.
  const wasm = Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  const files = {
    "w.js": WORKER,
    "empty.wasm": wasm,
    "empty.txt": wasm,
    "lib/answer.js": "onmessage = ({ data, ports }) => ports[0].postMessage(data + ' of a file');",
    "lib/part.mjs": "export const part = 'a part'; export const { url } = import.meta;",
  };
  await mkdir(join(dir, "lib"));
  for (const [path, content] of Object.entries(files)) await writeFile(join(dir, path), content);
  const worker = startNodeWorker(dir, {
    runtime: "js",
    entry: "w.js",
    files: Object.keys(files).map((path) => ({ path })),
    policy: "eval",
    requires,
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
    "[typeof process, typeof playground.node, typeof crypto.subtle, location.href, self instanceof WorkerGlobalScope]",
    "undefined,undefined,undefined,blob:null/worker,true",
  );
  for (const compile of ["compileStreaming", "instantiateStreaming"]) {
    await says(`WebAssembly.${compile}(fetch("empty.wasm")).then(() => "compiled")`, "compiled");
    await says(`WebAssembly.${compile}(fetch("empty.txt"))`, expect.stringContaining("TypeError"));
  }
  await worker.terminate();
});

it("starts with an empty environment, which may hold keys of whoever starts it (D243)", async () => {
  environments.length = 0;
  const { worker } = await started();
  expect(environments).toEqual([{}]);
  await worker.terminate();
});

it("imports a module from a blob: URL and from a file of the package, and nothing else", async () => {
  const written = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  const { worker, says } = await started();
  await says(
    `(async () => {
      const type = "text/javascript";
      const urlOf = (part) => URL.createObjectURL(new Blob([part], { type }));
      const file = playground.url("lib/part.mjs");
      // A module that imports the package's file, and one made of that file's Blob.
      const first = await import(urlOf(\`export { part } from "\${file}";\`));
      const url = urlOf(await (await fetch("lib/part.mjs")).blob());
      const second = import(url);
      URL.revokeObjectURL(url);
      return [first.part, (await second).part, (await second).url === url];
    })()`,
    "a part,a part,true",
  );
  // Browsers import no module without a JavaScript type.
  for (const from of [
    "URL.createObjectURL(new Blob(['export {}']))",
    "'./x.js'",
    "'blob:null/package/%'",
  ])
    await says(`import(${from})`, expect.stringMatching(/^TypeError: Failed to/));
  expect(worker.refused).toEqual([]);
  await says('import("node:fs")', expect.stringMatching(/^TypeError: Failed to fetch/));
  expect(worker.refused).toEqual(["node:fs"]);
  // Node.js calls its loader experimental, which nobody here can act on; any other warning is said.
  const said = () => written.mock.calls.join("");
  await says('(Buffer(1), "warned")', "warned");
  await expect.poll(said).toContain("DeprecationWarning");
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
    // Who has not heard yet may still ask it something.
    expect(() => worker.channel.send("1")).not.toThrow();
  }
});

it("says why Node.js ended its thread, which the worker cannot say", async () => {
  const { worker } = await started();
  // As it does at the memory limit; reaching the limit itself can end this process too.
  threads.at(-1)?.emit("error", new Error("reaching memory limit"));
  await worker.terminate();
  expect((await worker.exited)?.message).toBe("reaching memory limit");
});

/**
 * A program that starts a worker of `script`, sends it `hello` with a port, and gives what it
 * answers there, or the message of its error.
 */
const nested = (script: string, options: WorkerOptions = {}) => `(async () => {
  const blob = new Blob([${JSON.stringify(script)}], { type: "text/javascript" });
  const worker = new Worker(URL.createObjectURL(blob), ${JSON.stringify(options)});
  const { port1, port2 } = new MessageChannel();
  worker.postMessage("hello", [port2]);
  const heard = await new Promise((resolve) => {
    port1.onmessage = ({ data }) => resolve(data);
    worker.onerror = (event) => {
      event.preventDefault();
      resolve("error: " + event.message);
    };
  });
  worker.terminate();
  return heard;
})()`;
const answers = (value: string) =>
  `onmessage = async ({ data, ports: [port] }) => port.postMessage(String(await ${value}));`;

it("starts a classic worker, and a module where workers share memory, without the package's world", async () => {
  const shows = answers("[data, name, typeof playground, typeof process]");
  const { worker, says } = await started();
  await says(nested(shows, { name: "n" }), "hello,n,undefined,undefined");
  await says(nested(answers(nested(shows, { name: "in" }))), "hello,in,undefined,undefined");
  await says(nested('throw new Error("broke")'), "error: Uncaught Error: broke");
  // As Chromium in the frame.
  await says(nested(shows, { type: "module" }), "error: undefined");
  const fetches = answers('fetch("https://example.org/").catch(String)');
  await says(nested(fetches), "TypeError: Failed to fetch");
  expect(worker.refused).toEqual(["https://example.org/"]);
  await worker.terminate();

  const threaded = await started(["threads"]);
  await threaded.says(nested(shows, { type: "module" }), "hello,,undefined,undefined");
  // An Emscripten build names its own file so.
  const itself = `new Worker(playground.url("lib/answer.js"))`;
  await threaded.says(nested(shows).replace(/new Worker\(.*\)/, itself), "hello of a file");
  await threaded.worker.terminate();
});

it("hears the page and a timer between the messages that a program sends to itself, which keep their order", async () => {
  const { worker, says } = await started();
  // A program without an end: it computes for a moment, then gives the others a turn.
  const computes = `(() => {
    const { port1, port2 } = new MessageChannel();
    self.turns = self.ticks = 0;
    setInterval(() => self.ticks++, 1);
    port1.onmessage = () => {
      for (const end = performance.now() + 5; performance.now() < end; );
      self.turns++;
      port2.postMessage(null);
    };
    port2.postMessage(null);
  })()`;
  await says(computes, "undefined");
  await says(
    "new Promise((heard) => setTimeout(heard, 50)).then(() => turns < 100 && ticks > 2)",
    "true",
  );
  const inOrder = `new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const heard = [];
    const once = ({ data }) => { heard.push("once " + data); port1.removeEventListener("message", once); };
    port1.addEventListener("message", once);
    port1.onmessage = ({ data }) => { heard.push(data) === 4 && resolve(heard); };
    for (const n of [1, 2, 3]) port2.postMessage(n);
  })`;
  await says(inOrder, "once 1,1,2,3");
  // Each goes to who listens at its turn: a listener that was taken away hears no more, the next one does.
  const handed = `new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const heard = [];
    const listen = (n) => {
      const hear = ({ data }) => {
        heard.push(n + ":" + data);
        port1.removeEventListener("message", hear);
        if (n < 4) listen(n + 1); else setTimeout(() => resolve(heard), 20);
      };
      port1.addEventListener("message", hear);
    };
    listen(1);
    port1.start();
    for (const n of [1, 2, 3, 4, 5]) port2.postMessage(n);
  })`;
  await says(handed, "1:1,2:2,3:3,4:4");
  await worker.terminate();
});

it("hears all that a worker of its own says at once, in order, while that one prints", async () => {
  const written = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  try {
    const { worker, says } = await started();
    const script = `postMessage(1); console.log("out"); console.error("err"); postMessage(2);
      reportError(new Error("broke")); postMessage(3)`;
    const all = `new Promise((resolve) => {
      const own = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(script)}], { type: "text/javascript" })));
      const heard = [];
      own.onmessage = ({ data }) => { heard.push(data); if (data === 3) resolve(heard); };
      own.onerror = (event) => { event.preventDefault(); heard.push(event.message); };
    })`;
    await says(all, "1,2,Uncaught Error: broke,3");
    await vi.waitFor(() => {
      const lines = written.mock.calls.join("");
      expect([lines.includes("out"), lines.includes("err")]).toEqual([true, true]);
    });
    await worker.terminate();
  } finally {
    written.mockRestore();
  }
});

it("prints what a package writes on its console as text, not as commands to the terminal (D243)", async () => {
  const written: string[] = [];
  const write = vi.spyOn(process.stderr, "write").mockImplementation((text) => {
    written.push(String(text));
    return true;
  });
  try {
    const { worker, says } = await started();
    await says('[console.log("one\\u001b[2J"), console.error("two\\u009b2J")].length', "2");
    await vi.waitFor(() => {
      expect(written.join("")).toContain("one");
      expect(written.join("")).toContain("two");
    });
    await worker.terminate();
  } finally {
    write.mockRestore();
  }
  for (const raw of ["\u001b", "\u009b"]) expect(written.join("")).not.toContain(raw);
});

it("hears every message of its page once and in order, equal ones too", async () => {
  const { worker, says } = await started();
  await says("void (self.lines = [])", "undefined");
  worker.channel.send("{ for (const end = performance.now() + 50; performance.now() < end; ); }");
  for (const line of ["yes", "no", "yes", "quit"])
    worker.channel.send(`void lines.push("${line}")`);
  await says("lines", "yes,no,yes,quit");
  await worker.terminate();
});

it("tells the worker of an error or a rejection nothing caught, and ends with one it leaves", async () => {
  const throws = (message: string) => `void setTimeout(() => { throw new Error("${message}"); })`;
  const rejects = (message: string) => `void Promise.reject(new Error("${message}"))`;
  // The package's own event counts, as in the sandbox frame.
  const sends = (message: string) =>
    `void self.dispatchEvent(Object.assign(new Event("unhandledrejection", { cancelable: true }), { reason: new Error("${message}") }))`;
  for (const [type, fails] of [
    ["error", throws],
    ["unhandledrejection", rejects],
    ["unhandledrejection", sends],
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
