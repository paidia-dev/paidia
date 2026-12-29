// SPDX-License-Identifier: AGPL-3.0-or-later
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import { cp, mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { duplexPair } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { TLSSocket } from "node:tls";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { writeEngine } from "../build/engines.ts";
import { checkPackage, report } from "../conformance/kit.ts";
import { playgroundStatus } from "../core/controls/status.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import { createTranslator } from "../core/i18n.ts";
import {
  type Before,
  REMOTE_PROTOCOL,
  REMOTE_SUBPROTOCOL,
  type RemoteWorker,
  sha256Hex,
  signRemoteTicket,
  workerBuild,
} from "../protocol/index.ts";
import { checkMounts, loadEngines } from "./engines.ts";
import { listen } from "./listen.ts";
import type { LogEvent, SessionEvent } from "./log.ts";
import { type Jail, type Sandbox, unsafeProcess } from "./sandbox.ts";
import { serveEngines, type Tickets } from "./server.ts";
import { reset } from "./session.ts";
import { type EngineServer, startEngineServer } from "./testing.ts";

const echoFixture = join(import.meta.dirname, "..", "conformance", "fixtures", "echo");
const stdioServer = join(import.meta.dirname, "fixtures", "stdio-server.ts");
const cli = join(import.meta.dirname, "..", "build", "cli.ts");

/** The store path that Node is in: what a jail would need of the machine. */
const closure = [process.execPath.split("/").slice(0, 4).join("/")];
// An engine lists store paths alone, its Node.js among them. The gate skips nothing.
const runnable = process.execPath.startsWith("/nix/store/") || !!process.env["NIX_BUILD_TOP"];
beforeEach(({ skip }) =>
  skip(!runnable, "this Node.js is not of the Nix store, as an engine's is"),
);
const node = (...argv: string[]): RemoteWorker => ({
  command: [process.execPath, ...argv],
  closure,
});
const script = (code: string) => node("-e", code);

/** What the tests run: echo (hosted) and a package of workers that are plain processes. */
const workers: Record<string, RemoteWorker> = {
  stdio: node(stdioServer),
  // Exits 3 as `worker world` does when no variant can run here.
  noruntime: script("process.exit(3)"),
  // Exits before a first message.
  crash: script("process.exit(1)"),
  // Says nothing and lives until it is killed; writes its pid for the test.
  silent: script("setInterval(() => {}, 1000)"),
  // Asks for two default jails' memory.
  heavy: { ...script("setInterval(() => {}, 1000)"), limits: { memoryMiB: 1024 } },
  // States the processes and threads it needs: more than the default cap.
  // `busyMs` was a limit once: a key the remote does not know.
  threaded: {
    ...script("setInterval(() => {}, 1000)"),
    limits: { pids: 1024, busyMs: 130_000 } as { pids: number },
  },
  // Writes a frame that breaks the framing.
  garbage: script('process.stdout.write("x".repeat(2000)); setInterval(() => {}, 1000)'),
  // Writes a message over the remote's cap.
  loud: script(
    'const b = "x".repeat(600); process.stdout.write("Content-Length: " + b.length + "\\r\\n\\r\\n" + b); setInterval(() => {}, 1000)',
  ),
};
/** Writes so many messages of 1 MiB, once its page had time to stop reading, and lives until it is killed. */
const long = (times: number, then = "") =>
  script(
    `setTimeout(() => { for (let i = 0; i < ${times}; i++) process.stdout.write("Content-Length: 1048576\\r\\n\\r\\n" + "x".repeat(1048576)); ${then} }, 300); setInterval(() => {}, 1000)`,
  );
/** A package more, of workers that write much, and one that reads late. */
const writers: Record<string, RemoteWorker> = {
  // Writes messages with nothing in them for as long as it runs, or the numbers to 9,999 and
  // much on stderr, and ends.
  empty: script(
    'const b = "Content-Length: 0\\r\\n\\r\\n".repeat(3000); const go = () => process.stdout.write(b, go); go()',
  ),
  // Reads what it is sent after a while, and says how much it was.
  late: script(
    'let got = ""; setTimeout(() => process.stdin.on("data", (d) => { got += d; const n = got.split("Content-Length").length - 1; if (n === 93 && got.endsWith("}")) process.stdout.write("Content-Length: 2\\r\\n\\r\\n" + n); }), 1500)',
  ),
  // Reads nothing, closes its stdin, says so, and lives on.
  shut: script(
    "require('node:fs').closeSync(0); process.stdout.write('Content-Length: 2\\r\\n\\r\\n{}'); setInterval(() => {}, 1000)",
  ),
  // Write as much as the system takes over of a page that does not read, and more than that.
  some: long(2),
  much: long(12),
  // The same, and ends a second later: the test has seen by then that its page is full.
  ends: long(2, "setTimeout(() => process.exit(0), 1000);"),
  count: script(
    'let out = ""; for (let i = 0; i < 10000; i++) out += "Content-Length: 4\\r\\n\\r\\n" + String(i).padStart(4, "0"); process.stdout.write(out); process.stderr.write("e".repeat(300000))',
  ),
};

let engines: string;
let echoBuild: string;
let nativeBuild: string;
let writersBuild: string;
let server: EngineServer;

/** An example that needs the lazy file (D189), which a worker gets from the engine's directory. */
const WORLD = {
  "examples/world.echo": "world\nfarewell\n",
  "examples/world.out": "hello, world\nfarewell\ngoodbye\n",
};

/** The echo fixture with `edit`, and with `files` in place of its own before it is assembled. */
async function assembled(
  edit: (source: ManifestSource) => void,
  files: Readonly<Record<string, string>> = {},
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "remote-pkg-"));
  await cp(echoFixture, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  edit(source);
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  await assemble(dir, source);
  return dir;
}

beforeAll(async () => {
  if (!runnable) return;
  engines = await mkdtemp(join(tmpdir(), "remote-engines-"));
  const hosted = [process.execPath, cli];
  const echo = await writeEngine(await assembled(() => {}, WORLD), engines, { hosted, closure });
  echoBuild = echo.build;
  const engineOf = async (name: string, native: Record<string, RemoteWorker>) => {
    // The manifest lists each entry's hash, so the entries come first.
    const declared: ManifestSource["workers"] = [];
    for (const [id, entry] of Object.entries(native))
      declared.push({
        id,
        serves: declared.length === 0 ? ["lsp", "outputs"] : [],
        variants: [],
        remote: { build: await workerBuild(entry) },
      });
    const dir = await assembled((source) => {
      source.id = name;
      source.workers = declared;
    });
    return (await writeEngine(dir, engines, { hosted, native })).build;
  };
  nativeBuild = await engineOf("native", workers);
  writersBuild = await engineOf("writers", writers);
  // The worker `threaded` needs more processes than the default cap, and asks for a limit that is none: the start says so.
  const notices: string[] = [];
  server = await startEngineServer({
    engines: [engines],
    log: (event) => {
      if (event.event === "warning") notices.push(event.message);
    },
  });
  expect(notices).toEqual([
    `engine native.${nativeBuild}: worker threaded needs 1024 processes, above limits.caps.pids (512): its sessions are refused (4507 processes)`,
    `engine native.${nativeBuild}: worker threaded asks for limits.busyMs, which this remote does not know: it has no effect`,
  ]);
}, 60_000);

afterAll(async () => {
  await server?.close();
});

/** A raw client: what a page does, without the page. */
class Client {
  readonly ws: WebSocket;
  readonly frames: string[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  #waiting: (() => void)[] = [];

  constructor(
    url: string,
    options: { origin?: string; headers?: Record<string, string>; protocols?: string[] } = {},
  ) {
    this.ws = new WebSocket(url, options.protocols ?? [REMOTE_SUBPROTOCOL], {
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      ...(options.headers ? { headers: options.headers } : {}),
    });
    this.ws.on("message", (data, isBinary) => {
      if (!isBinary) this.frames.push(data.toString());
      for (const w of this.#waiting.splice(0)) w();
    });
    this.closed = new Promise((resolve) => {
      this.ws.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
      this.ws.on("error", () => resolve({ code: -1, reason: "handshake failed" }));
    });
    this.closed.then(() => {
      for (const w of this.#waiting.splice(0)) w();
    });
  }

  opened = () =>
    new Promise<void>((resolve, reject) => {
      this.ws.once("open", resolve);
      this.ws.once("error", reject);
    });

  send = (text: string | Buffer, binary = false) => this.ws.send(text, { binary });

  async frame(n: number): Promise<string> {
    while (this.frames.length <= n) {
      let done = false;
      await new Promise<void>((resolve, reject) => {
        // Before the test's own time is up, which would not say what it waited for.
        const late = setTimeout(
          () => reject(new Error(`no frame ${n} in 20 s, after ${JSON.stringify(this.frames)}`)),
          20_000,
        );
        const go = () => {
          clearTimeout(late);
          resolve();
        };
        this.#waiting.push(go);
        void this.closed.then(() => {
          done = true;
          go();
        });
      });
      if (done && this.frames.length <= n) throw new Error(`closed before frame ${n}`);
    }
    return this.frames[n] as string;
  }
}

/** A connection that keeps to no protocol: what a script may send, and what it does after a close. */
class Raw {
  readonly socket: Socket;
  /** The close frame that the remote sent, and the end of the connection. */
  readonly told: Promise<{ code: number; reason: string }>;
  readonly gone: Promise<void>;
  #seen = Buffer.alloc(0);

  constructor(url: string) {
    const { host, port, hostname } = new URL(url);
    this.socket = connect(Number(port), hostname);
    this.socket.on("error", () => {});
    this.socket.write(
      `GET / HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: ${REMOTE_SUBPROTOCOL}\r\n\r\n`,
    );
    this.gone = new Promise((resolve) => this.socket.on("close", () => resolve()));
    this.told = new Promise((resolve) =>
      this.socket.on("data", (piece: Buffer) => {
        this.#seen = Buffer.concat([this.#seen, piece]);
        const close = this.frames().find((f) => f.opcode === 8);
        if (close)
          resolve({ code: close.body.readUInt16BE(0), reason: close.body.toString("utf8", 2) });
      }),
    );
  }

  /** What the remote sent, frame by frame; it sends none over 64 KiB here. */
  frames(): { opcode: number; body: Buffer }[] {
    const found = [];
    const head = this.#seen.indexOf("\r\n\r\n");
    for (let at = head + 4; head >= 0 && at + 2 <= this.#seen.length; ) {
      const short = this.#seen.readUInt8(at + 1);
      const from = short === 126 ? at + 4 : at + 2;
      const size = short === 126 ? this.#seen.readUInt16BE(at + 2) : short;
      found.push({
        opcode: this.#seen.readUInt8(at) & 15,
        body: this.#seen.subarray(from, from + size),
      });
      at = from + size;
    }
    return found;
  }

  /** Frames of one kind in one piece, masked with zeros; `size` promises more than is sent. */
  send(opcode: number, body: string | Buffer = "", { times = 1, size = body.length } = {}): void {
    const head = Buffer.alloc(14);
    head.writeUInt8(0x80 | opcode, 0);
    head.writeUInt8(0x80 | 127, 1);
    head.writeBigUInt64BE(BigInt(size), 2);
    const short = Buffer.from([0x80 | opcode, 0x80 | size, 0, 0, 0, 0]);
    const frame = Buffer.concat([size < 126 ? short : head, Buffer.from(body)]);
    this.socket.write(Buffer.concat(Array(times).fill(frame)));
  }
}

const helloFor = async (over: object = {}, ticket = true) =>
  JSON.stringify({
    paidia: REMOTE_PROTOCOL,
    package: "native",
    build: nativeBuild,
    worker: "stdio",
    ...(ticket ? { ticket: await server.ticket() } : {}),
    ...over,
  });

async function start(worker: string, over: object = {}): Promise<Client> {
  const client = new Client(server.url);
  await client.opened();
  client.send(await helloFor({ worker, ...over }));
  return client;
}

describe("a worker through the remote", () => {
  it("passes the conformance kit, echo hosted under Node (the S1 gate)", async () => {
    const dir = await assembled(() => {}, WORLD);
    const findings = await checkPackage(dir, {
      diagnostic: { text: "fine\n!wrong" },
      invalid: { text: "fine\n!wrong" },
      hover: { text: "abc", line: 0, character: 1, contains: "3 characters" },
      completion: { text: "", line: 0, character: 0, label: "shout" },
      patienceMs: 10_000,
      remote: {
        url: server.url,
        ticket: () => server.ticket(),
        engines,
      },
    });
    expect(report(findings)).not.toContain("FAIL");
    expect(findings.map((f) => f.check)).toEqual(
      expect.arrayContaining([
        "remote.json",
        "remote: a bad hello",
        "remote: an unknown build",
        "remote: run on world",
      ]),
    );
    expect(echoBuild).toMatch(/^[0-9a-f]{64}$/);
  }, 60_000);

  it("fails the kit for a remote that does not hold the build", async () => {
    const dir = await assembled((source) => {
      source.version = "9.9.9";
    });
    const findings = await checkPackage(dir, {
      remote: { url: server.url, ticket: () => server.ticket() },
    });
    expect(report(findings)).toMatch(/FAIL remote: start: .*4404 \(unknown-build\)/);
  }, 30_000);

  it("fails the kit at once, with the close, for a worker the remote ends", async () => {
    const entry = workers["crash"] as RemoteWorker;
    const dir = await assembled((source) => {
      source.id = "crashy";
      source.workers = [
        {
          id: "server",
          serves: ["lsp", "outputs"],
          variants: [],
          remote: { build: "0".repeat(64) },
        },
      ];
    });
    // The manifest lists the entry's hash, so assemble again with the right one.
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    (source.workers[0] as ManifestSource["workers"][number]).remote = {
      build: await workerBuild(entry),
    };
    await assemble(dir, source);
    const out = await mkdtemp(join(tmpdir(), "remote-engines-"));
    await writeEngine(dir, out, { hosted: [process.execPath, cli], native: { server: entry } });
    const own = await startEngineServer({ engines: [out] });
    const began = Date.now();
    const findings = await checkPackage(dir, {
      remote: { url: own.url, ticket: () => own.ticket() },
    });
    await own.close();
    expect(report(findings)).toMatch(/FAIL remote: initialize: .*closed 4500 \(start\)/);
    expect(Date.now() - began).toBeLessThan(20_000);
  }, 40_000);

  it("runs a worker written with stdioEndpoint(): welcome, then JSON-RPC both ways", async () => {
    const client = await start("stdio");
    const welcome = JSON.parse(await client.frame(0)) as Before;
    expect(welcome).toMatchObject({
      paidia: 1,
      resumed: false,
      received: 0,
      limits: {
        upBytes: 1048576,
        downBytes: 4194304,
        wallSeconds: 1800,
        idleSeconds: 600,
        resumeSeconds: 0,
      },
      features: [],
      source: "https://github.com/paidia-dev/paidia",
    });
    client.send(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { capabilities: {} } }),
    );
    const answer = JSON.parse(await client.frame(1));
    expect(answer).toMatchObject({ id: 1, result: { serverInfo: { name: "stdio-fixture" } } });
    // A run that the manifest does not allow is answered by the remote (./inputs.ts).
    const ghost = { output: "ghost", textDocument: { uri: "file:///a", version: 1 } };
    client.send(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "playground/produce", params: ghost }),
    );
    expect(JSON.parse(await client.frame(2))).toMatchObject({ id: 2, error: { code: -32602 } });
    client.ws.close(1000);
    expect(await client.closed).toMatchObject({ code: 1000 });
  });

  it("ends the process when the socket closes, and leaves nothing", async () => {
    const client = await start("stdio");
    await client.frame(0);
    client.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }));
    await client.frame(1);
    const method = "completionItem/resolve";
    client.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method, params: { label: "" } }));
    // The method needs `initialize` first; the pid is in the result.
    const { result } = JSON.parse(await client.frame(2)) as { result: { label: string } };
    const pid = Number(result.label);
    expect(() => process.kill(pid, 0)).not.toThrow();
    client.ws.close(1000);
    await client.closed;
    for (let i = 0; i < 100 && server.sessions() > 0; i++)
      await new Promise((r) => setTimeout(r, 20));
    expect(server.sessions()).toBe(0);
    for (let i = 0; i < 100; i++) {
      try {
        process.kill(pid, 0);
      } catch {
        return;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`process ${pid} is still running`);
  });

  it("closes 4404 no-runtime for a worker with nothing runnable here", async () => {
    const client = await start("noruntime");
    expect(await client.closed).toEqual({ code: 4404, reason: "no-runtime" });
  });

  it("gives a session as long as its engine's limits say, also past the defaults", async () => {
    const long = await startEngineServer({
      engines: [engines],
      limits: { defaults: { wallSeconds: 7200, idleSeconds: 3600 } },
    });
    const client = new Client(long.url);
    await client.opened();
    client.send(await helloFor({ worker: "silent", ticket: await long.ticket() }, false));
    expect(JSON.parse(await client.frame(0)).limits).toMatchObject({
      wallSeconds: 7200,
      idleSeconds: 3600,
    });
    await long.close();
  });

  it("closes 4500 start for a process that exits before a first message", async () => {
    const client = await start("crash");
    expect(await client.closed).toEqual({ code: 4500, reason: "start" });
  });

  it("closes 4507 output for a worker that breaks the framing or sends a frame over the cap", async () => {
    const garbage = await start("garbage");
    expect(await garbage.closed).toEqual({ code: 4507, reason: "output" });
    const loud = await startEngineServer({ engines: [engines], constants: { downBytes: 500 } });
    const client = new Client(loud.url);
    await client.opened();
    client.send(await helloFor({ worker: "loud", ticket: await loud.ticket() }, false));
    expect(await client.closed).toEqual({ code: 4507, reason: "output" });
    await loud.close();
  });

  it("answers GET info with the engines and the source", async () => {
    const url = `http${server.url.slice(2)}info`;
    const info = (await (await fetch(url)).json()) as {
      engines: { id: string }[];
      source: string;
      version: string;
    };
    expect(info["paidia-remote" as never]).toBe(1);
    expect(info.engines.map((e) => e.id).sort()).toEqual(["echo", "native", "writers"]);
    expect(info.source).toBe("https://github.com/paidia-dev/paidia");
    const root = JSON.parse(
      await readFile(join(import.meta.dirname, "../../package.json"), "utf8"),
    );
    expect(info.version).toBe(root.paidia.version);
    expect((await fetch(`http${server.url.slice(2)}elsewhere`)).status).toBe(404);
  });
});

describe("refusals", () => {
  it("a bad hello: not JSON, wrong shape, too long to be one, binary, or none in time", async () => {
    const long = `${" ".repeat(16 * 1024)}${await helloFor()}`;
    for (const text of ["nope", JSON.stringify({ paidia: 1 }), JSON.stringify([]), long]) {
      const client = new Client(server.url);
      await client.opened();
      client.send(text);
      expect(await client.closed).toEqual({ code: 4400, reason: "bad-hello" });
    }
    const binary = new Client(server.url);
    await binary.opened();
    binary.send(Buffer.from([1, 2, 3]), true);
    expect(await binary.closed).toMatchObject({ code: 1003 });
    const slow = await startEngineServer({ engines: [engines], constants: { helloMs: 100 } });
    const late = new Client(slow.url);
    expect(await late.closed).toEqual({ code: 4400, reason: "late-hello" });
    await slow.close();
  });

  it("an unknown build or worker: 4404", async () => {
    for (const [over, word] of [
      [{ build: "0".repeat(64) }, "unknown-build"],
      [{ worker: "nobody" }, "unknown-worker"],
      [{ package: "ghost" }, "unknown-build"],
    ] as const) {
      const client = new Client(server.url);
      await client.opened();
      client.send(await helloFor(over));
      expect(await client.closed).toEqual({ code: 4404, reason: word });
    }
  });

  it("no ticket of the secret in use or the one before it; one of a third: 4401", async () => {
    const [secret, previousSecret, third] = [1, 2, 3].map((n) => new Uint8Array(32).fill(n));
    const moving = await startEngineServer({
      engines: [engines],
      tickets: { secret, previousSecret } as Tickets,
    });
    const close = async (by: Uint8Array | undefined) => {
      const client = new Client(moving.url);
      await client.opened();
      const audience = moving.url;
      const ticket = await signRemoteTicket(by as Uint8Array, { ttlSeconds: 60, audience });
      client.send(await helloFor({ worker: "silent", ticket }, false));
      const first = await Promise.race([client.frame(0), client.closed]);
      client.ws.close();
      return typeof first === "string" ? "welcome" : first.code;
    };
    expect([await close(secret), await close(previousSecret), await close(third)]).toEqual([
      "welcome",
      "welcome",
      4401,
    ]);
    await moving.close();
  });

  it("a ticket that is missing, wrong, for another remote, or expired: 4401, never echoed", async () => {
    const now = Date.now();
    const forged = await signRemoteTicket(new Uint8Array(32).fill(1), {
      ttlSeconds: 60,
      audience: server.url,
    });
    const elsewhere = await signRemoteTicket(server.secret, {
      ttlSeconds: 60,
      audience: "wss://run.example.org/",
    });
    const expired = await signRemoteTicket(server.secret, {
      ttlSeconds: 1,
      audience: server.url,
      now: now - 10_000,
    });
    for (const ticket of [undefined, "v1.x.y", forged, elsewhere, expired]) {
      const client = new Client(server.url);
      await client.opened();
      client.send(await helloFor(ticket === undefined ? {} : { ticket }, false));
      const close = await client.closed;
      expect(close).toEqual({ code: 4401, reason: "ticket" });
      if (ticket) expect(close.reason).not.toContain(ticket);
    }
  });

  it("an origin outside the list: 4403, after the handshake, having read nothing", async () => {
    const guarded = await startEngineServer({
      engines: [engines],
      origins: ["https://example.org"],
    });
    const wrong = new Client(guarded.url, { origin: "https://evil.example" });
    expect(await wrong.closed).toEqual({ code: 4403, reason: "origin" });
    const none = new Client(guarded.url);
    await none.opened();
    none.send("x");
    expect((await none.closed).code).toBe(4400);
    const right = new Client(guarded.url, { origin: "https://example.org" });
    await right.opened();
    right.send(
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker: "stdio",
        ticket: await guarded.ticket(),
      }),
    );
    expect(JSON.parse(await right.frame(0))).toMatchObject({ resumed: false });
    right.ws.close(1000);
    await guarded.close();
  });

  it("each have a line in the log, with what the operator needs of it and no address", async () => {
    const secret = new Uint8Array(32).fill(7);
    const lines: LogEvent[] = [];
    const own = await startEngineServer({
      engines: [engines],
      origins: ["https://example.org"],
      tickets: { secret },
      log: (event) => {
        if (event.event === "refused") lines.push(event);
      },
    });
    const signed = (by: Uint8Array, audience = own.url) =>
      signRemoteTicket(by, { ttlSeconds: 60, audience });
    const asks = { package: "native", build: nativeBuild, worker: "stdio" };
    const refused = async (hello: object, origin = "https://example.org") => {
      const client = new Client(own.url, { origin });
      await client.opened();
      client.send(JSON.stringify({ paidia: 1, ...asks, ...hello }));
      await client.closed;
    };
    await refused({});
    await refused({ ticket: await signed(new Uint8Array(32).fill(8)) });
    await refused({ ticket: await signed(secret, "wss://run.example.org/") });
    await refused({ ticket: await own.ticket(), build: "0".repeat(64) });
    await refused({ ticket: await own.ticket(), worker: "nobody" });
    await refused({ paidia: 7 });
    await refused({}, "https://evil.example");
    own.setMaintenance(true);
    await refused({});
    expect(lines.map(({ event: _event, time: _time, ...line }) => line)).toEqual([
      { code: 4401, reason: "ticket", ticket: "missing", ...asks },
      { code: 4401, reason: "ticket", ticket: "signature", ...asks },
      { code: 4401, reason: "ticket", ticket: "audience", ...asks },
      { code: 4404, reason: "unknown-build", ...asks, build: "0".repeat(64) },
      { code: 4404, reason: "unknown-worker", ...asks, worker: "nobody" },
      { code: 4400, reason: "bad-hello" },
      { code: 4403, reason: "origin", origin: "https://evil.example" },
      { code: 4503, reason: "maintenance" },
    ]);
    expect(JSON.stringify(lines)).not.toContain("127.0.0.1");
    await own.close();
  });

  it("a handshake without the subprotocol fails", async () => {
    const client = new Client(server.url, { protocols: ["something-else"] });
    expect((await client.closed).code).toBe(-1);
    const none = new WebSocket(server.url);
    await new Promise((resolve) => none.on("error", resolve));
  });

  it("a Host that is not loopback fails: no DNS rebinding to a plain process", async () => {
    const client = new Client(server.url, { headers: { Host: "evil.example" } });
    expect((await client.closed).code).toBe(-1);
  });
});

describe("a request the remote cannot read", () => {
  const raw = (text: string) =>
    new Promise<string>((resolve) => {
      const { port } = new URL(server.url);
      const socket = connect(Number(port), "127.0.0.1", () => socket.write(text));
      let answer = "";
      socket.on("data", (d) => {
        answer += d.toString();
      });
      socket.on("error", () => {});
      socket.on("close", () => resolve(answer));
      setTimeout(() => socket.destroy(), 1000).unref();
    });
  const upgrade = (target: string) =>
    `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: ${REMOTE_SUBPROTOCOL}\r\n\r\n`;

  it("is answered or cut off, and the next session still starts", async () => {
    await raw("TRACE / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    await raw("GET /info HTTP/1.1\r\nHost: [\r\n\r\n");
    await raw(upgrade("//["));
    await raw(upgrade("http://[/"));
    const client = await start("stdio");
    expect(JSON.parse(await client.frame(0))).toMatchObject({ resumed: false });
    client.ws.close();
  });
});

describe("limits", () => {
  it("queues a hello over the jail limit, with its place, and admits it when one ends", async () => {
    const small = await startEngineServer({
      engines: [engines],
      limits: { jails: 1, sessionsPerClient: 2 },
    });
    const hello = async (worker: string) =>
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker,
        ticket: await small.ticket(),
      });
    const first = new Client(small.url);
    await first.opened();
    first.send(await hello("silent"));
    await first.frame(0);
    const second = new Client(small.url);
    await second.opened();
    second.send(await hello("silent"));
    const waiting = JSON.parse(await second.frame(0));
    expect(waiting).toEqual({ paidia: 1, queued: 1 });
    // The page says the number as it comes: the only one who waits is first in the line.
    const page = {
      state: { package: "loaded", remote: { host: "h", status: "queued", queued: waiting.queued } },
    } as unknown as PlaygroundModel;
    expect(playgroundStatus(page, createTranslator("en"))).toContain("place 1");
    first.ws.close(1000);
    await first.closed;
    expect(JSON.parse(await second.frame(1))).toMatchObject({ resumed: false });
    second.ws.close(1000);
    await second.closed;
    await small.close();
  });

  it("counts the memory a jail applies for: one that asks for two defaults leaves no room for a second", async () => {
    const small = await startEngineServer({
      engines: [engines],
      limits: { jails: 2, totalMemoryMiB: 1280, sessionsPerClient: 8 },
    });
    const hello = async (worker: string) =>
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker,
        ticket: await small.ticket(),
      });
    const first = new Client(small.url);
    await first.opened();
    first.send(await hello("heavy"));
    await first.frame(0);
    const second = new Client(small.url);
    await second.opened();
    second.send(await hello("silent"));
    expect(JSON.parse(await second.frame(0))).toEqual({ paidia: 1, queued: 1 });
    first.ws.close(1000);
    await first.closed;
    expect(JSON.parse(await second.frame(1))).toMatchObject({ resumed: false });
    second.ws.close(1000);
    await second.closed;
    await small.close();
  });

  /** A server with one jail, which is taken, and what a client says to ask for another. */
  const taken = async (queueSeconds: number) => {
    const server = await startEngineServer({
      engines: [engines],
      limits: { jails: 1, queuePlaces: 1, sessionsPerClient: 8, queueSeconds },
    });
    const asks = async () => {
      const client = new Client(server.url);
      await client.opened();
      client.send(
        JSON.stringify({
          paidia: 1,
          package: "native",
          build: nativeBuild,
          worker: "silent",
          ticket: await server.ticket(),
        }),
      );
      return client;
    };
    const held = await asks();
    await held.frame(0);
    return { asks, close: () => server.close() };
  };

  it("refuses with 4503 when the queue is full", async () => {
    // The one place stays taken however slow the machine is.
    const server = await taken(600);
    const both = [await server.asks(), await server.asks()];
    expect(await Promise.race(both.map((client) => client.closed))).toMatchObject({
      code: 4503,
      reason: expect.stringMatching(/^queue-full; retry=\d+$/),
    });
    await server.close();
  });

  it("refuses with 4503 when the wait is over", async () => {
    const server = await taken(1);
    expect(await (await server.asks()).closed).toMatchObject({
      code: 4503,
      reason: expect.stringMatching(/^queue-timeout; retry=\d+$/),
    });
    await server.close();
  });

  it("refuses with 4429 beyond a client's caps", async () => {
    const small = await startEngineServer({ engines: [engines], limits: { sessionsPerClient: 1 } });
    const hello = async () =>
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker: "silent",
        ticket: await small.ticket(),
      });
    const first = new Client(small.url);
    await first.opened();
    first.send(await hello());
    await first.frame(0);
    const second = new Client(small.url);
    await second.opened();
    second.send(await hello());
    expect(await second.closed).toMatchObject({ code: 4429 });
    first.ws.close(1000);
    await small.close();
  });

  it("ends an idle session with 4507 idle, after the jail's idleSeconds", async () => {
    const small = await startEngineServer({
      engines: [engines],
      limits: { defaults: { idleSeconds: 1 } },
    });
    const client = new Client(small.url);
    await client.opened();
    client.send(
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker: "silent",
        ticket: await small.ticket(),
      }),
    );
    expect(await client.closed).toEqual({ code: 4507, reason: "idle" });
    await small.close();
  });

  it("leaves no idle clock behind when the worker writes after the close", async () => {
    const idleSeconds = 543;
    const inner = unsafeProcess();
    const set = vi.spyOn(globalThis, "setTimeout");
    const cleared = vi.spyOn(globalThis, "clearTimeout");
    const small = await startEngineServer({
      engines: [engines],
      limits: { defaults: { idleSeconds } },
      sandbox: {
        ...inner,
        spawn: async (spec, limits) => {
          const jail = await inner.spawn(spec, limits);
          const usage = () => {
            jail.stdout.emit("data", Buffer.from("Content-Length: 2\r\n\r\n{}"));
            return jail.usage();
          };
          return { ...jail, usage };
        },
      },
    });
    const client = new Client(small.url);
    await client.opened();
    client.send(await helloFor({ worker: "silent", ticket: await small.ticket() }));
    await client.frame(0);
    client.ws.close(1000);
    await vi.waitFor(() => expect(small.sessions()).toBe(0));
    const clocks = set.mock.results.filter((_, i) => set.mock.calls[i]?.[1] === idleSeconds * 1000);
    expect(clocks.length).toBeGreaterThan(0);
    for (const { value } of clocks) expect(cleared).toHaveBeenCalledWith(value);
    vi.restoreAllMocks();
    await small.close();
  });

  it("ends a frame flood with 4429 rate", async () => {
    const small = await startEngineServer({
      engines: [engines],
      constants: { framesPerSecond: 5 },
    });
    const client = new Client(small.url);
    await client.opened();
    client.send(
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker: "silent",
        ticket: await small.ticket(),
      }),
    );
    await client.frame(0);
    for (let i = 0; i < 20; i++) client.send('{"jsonrpc":"2.0","method":"x"}');
    expect(await client.closed).toMatchObject({ code: 4429 });
    await small.close();
  });

  it.each(["before its hello", "after its welcome"])(
    "ends a flood of pongs, and of pings whose pongs are awaited, %s with 4429 rate, and cuts it if it goes on",
    async (when) => {
      for (const [opcode, lot] of [
        [10, 200],
        [9, 50],
      ] as const) {
        const raw = new Raw(server.url);
        if (when === "after its welcome") raw.send(1, await helloFor({ worker: "silent" }));
        const opened = when === "after its welcome" ? 1 : 0;
        await vi.waitFor(() => expect(raw.frames().length).toBe(opened));
        const began = Date.now();
        for (let sent = lot; sent <= 200; sent += lot) {
          raw.send(opcode, "", { times: lot });
          if (opcode === 9)
            await Promise.race([
              raw.told,
              vi.waitFor(() => expect(raw.frames().length).toBe(opened + sent), { interval: 1 }),
            ]);
        }
        expect(await raw.told).toEqual({ code: 4429, reason: "rate; retry=5" });
        // It does not answer the close, and goes on: it is cut.
        raw.send(10, "", { times: 200 });
        await raw.gone;
        expect(Date.now() - began).toBeLessThan(1000);
      }
    },
  );

  it("holds no more than a hello of a connection that has no session, and reads no more of a refused one", async () => {
    const lines: LogEvent[] = [];
    const small = await startEngineServer({
      engines: [engines],
      constants: { greetingsPerAddress: 1 },
      log: (line) => lines.push(line),
    });
    const refused = () => lines.flatMap((line) => (line.event === "refused" ? line.reason : []));
    const half = new Raw(small.url);
    half.send(1, "x".repeat(100 * 1024), { size: 1024 * 1024 });
    await half.gone;
    expect(refused()).toEqual(["bad-hello"]);
    // Turned away, it neither answers the close nor ends: it keeps its place, until it sends on.
    const wrong = new Raw(small.url);
    wrong.send(1, "nope");
    expect(await wrong.told).toEqual({ code: 4400, reason: "bad-hello" });
    expect(await new Client(small.url).closed).toMatchObject({ reason: "busy-sockets; retry=5" });
    const began = Date.now();
    wrong.send(1, "x".repeat(20 * 1024));
    await wrong.gone;
    expect(Date.now() - began).toBeLessThan(1000);
    const next = new Client(small.url);
    await next.opened();
    next.send(await helloFor({ worker: "silent", ticket: await small.ticket() }));
    await next.frame(0);
    await small.close();
  });

  it("lets a reader in where connections that say nothing hold every place", async () => {
    const small = await startEngineServer({ engines: [engines], constants: { greetings: 2 } });
    const silent = [new Client(small.url), new Client(small.url)];
    for (const client of silent) await client.opened();
    const page = new Client(small.url);
    await page.opened();
    page.send(await helloFor({ worker: "silent", ticket: await small.ticket() }));
    await page.frame(0);
    expect(await silent[0]?.closed).toEqual({ code: 4429, reason: "busy-sockets; retry=5" });
    expect(silent[1]?.ws.readyState).toBe(WebSocket.OPEN);
    await small.close();
  });

  it("tells a page that was just sending why its session ended, and cuts one that sends on", async () => {
    const small = await startEngineServer({ engines: [engines] });
    const hello = await helloFor({ worker: "silent", ticket: await small.ticket() });
    const page = new Client(small.url);
    await page.opened();
    page.send(hello);
    await page.frame(0);
    const raw = new Raw(small.url);
    raw.send(1, hello);
    await vi.waitFor(() => expect(raw.frames().length).toBe(1));
    page.send("x".repeat(1024 * 1024));
    const closing = small.close();
    expect(await page.closed).toEqual({ code: 1001, reason: "" });
    expect(await raw.told).toMatchObject({ code: 1001 });
    const began = Date.now();
    raw.send(1, "x".repeat(1024 * 1024));
    await sleep(200);
    expect(raw.socket.closed).toBe(false);
    raw.send(1, "x".repeat(100 * 1024));
    await raw.gone;
    expect(Date.now() - began).toBeLessThan(1000);
    await closing;
  });

  it("keeps no answer of its own for a page that does not read (4429 rate)", async () => {
    let ended: SessionEvent | undefined;
    const small = await startEngineServer({
      engines: [engines],
      log: (event) => {
        if (event.event === "session") ended = event;
      },
    });
    const client = new Client(small.url);
    await client.opened();
    client.send(await helloFor({ ticket: await small.ticket() }));
    const ask = (id: number, method: string, params: object) =>
      client.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    await client.frame(0);
    ask(0, "initialize", {});
    await client.frame(1);
    // The page reads no more, and what its worker writes waits for it: more than a connection holds.
    client.ws.pause();
    for (const id of [1, 2, 3]) ask(id, "completionItem/resolve", { label: "long" });
    const refused = JSON.stringify({
      jsonrpc: "2.0",
      id: 4,
      method: "playground/produce",
      params: { output: "ghost" },
    });
    for (let i = 0; i < 100 && !ended; i++) {
      client.send(refused);
      await sleep(20);
    }
    expect(ended).toMatchObject({ code: 4429, reason: "rate; retry=5" });
    client.ws.terminate();
    await small.close();
  });

  it("reads no more of a reader whose messages took its share of the thread, in any of its sessions (4429 rate)", async () => {
    // A share that the first message uses up, and that does not come back.
    const small = await startEngineServer({
      engines: [engines],
      limits: { jails: 3 },
      constants: { shareMsPerSecond: 0, shareBurstMs: 1e-6, packetMs: 0 },
    });
    const open = async (subject: string) => {
      const client = new Client(small.url);
      await client.opened();
      client.send(
        JSON.stringify({
          paidia: 1,
          package: "native",
          build: nativeBuild,
          worker: "stdio",
          ticket: await small.ticket({ subject }),
        }),
      );
      await client.frame(0);
      return client;
    };
    const ask = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const [one, two, other] = [await open("a"), await open("a"), await open("b")];
    one.send(ask);
    expect(JSON.parse(await one.frame(1))).toMatchObject({ id: 1 });
    two.send(ask);
    expect(await two.closed).toMatchObject({ code: 4429, reason: "rate; retry=5" });
    other.send(ask);
    expect(JSON.parse(await other.frame(1))).toMatchObject({ id: 1 });
    await small.close();
  });

  it("counts the packets that a message came in against the share, however fast it is read (4429 rate)", async () => {
    const small = await startEngineServer({
      engines: [engines],
      constants: { shareMsPerSecond: 0, shareBurstMs: 20, packetMs: 1 },
    });
    const raw = new Raw(small.url);
    raw.socket.setNoDelay(true);
    raw.send(1, await helloFor({ worker: "silent", ticket: await small.ticket() }));
    await vi.waitFor(() => expect(raw.frames().length).toBe(1));
    const text = JSON.stringify({ jsonrpc: "2.0", method: "x" });
    for (const byte of [0x81, 0x80 | text.length, 0, 0, 0, 0, ...Buffer.from(text)]) {
      raw.socket.write(Buffer.from([byte]));
      await sleep(1);
    }
    raw.send(1, text);
    expect(await raw.told).toEqual({ code: 4429, reason: "rate; retry=5" });
    await small.close();
  });

  it.each([
    ["in one frame", 1000, { messagePieces: 40 }, 1008],
    ["in frames of 10 bytes", 10, { messagePieces: 40 }, 1008],
    // Pings of 125 bytes, and no message.
    ["in pings", 0, { messagePieces: 40 }, 1008],
    // The share counts them as they come: it is used up when the next message is due.
    ["of another session", 10, { shareMsPerSecond: 0, shareBurstMs: 20, packetMs: 1 }, 4429],
  ])("counts the packets of a message that never ends: %s", async (_, size, constants, code) => {
    const small = await startEngineServer({ engines: [engines], constants });
    const open = async () => {
      const raw = new Raw(small.url);
      raw.socket.setNoDelay(true);
      raw.send(1, await helloFor({ worker: "silent", ticket: await small.ticket() }));
      await vi.waitFor(() => expect(raw.frames().length).toBe(1));
      return raw;
    };
    const raw = await open();
    const other = code === 4429 ? await open() : raw;
    const frame = (first: number, length: number) =>
      Buffer.concat([
        length < 126
          ? Buffer.from([first, 0x80 | length])
          : Buffer.from([first, 0x80 | 126, length >> 8, length & 255]),
        Buffer.alloc(4),
        Buffer.alloc(length, "x"),
      ]);
    const bytes =
      size === 0
        ? frame(0x89, 125)
        : Buffer.concat([frame(0x01, size), ...Array(5).fill(frame(0x00, size))]);
    for (const byte of bytes.subarray(0, 60)) {
      raw.socket.write(Buffer.from([byte]));
      await sleep(1);
    }
    if (other !== raw) other.send(1, JSON.stringify({ jsonrpc: "2.0", method: "x" }));
    expect(await other.told).toMatchObject({ code });
    await small.close();
  });

  it("takes a message in 256 frames at most (1008)", async () => {
    const raw = new Raw(server.url);
    raw.send(1, await helloFor({ worker: "silent" }));
    await vi.waitFor(() => expect(raw.frames().length).toBe(1));
    // The first of a message, then more of it, each with nothing in it.
    const more = (times: number) => Array(times).fill([0x00, 0x80, 0, 0, 0, 0]).flat();
    raw.socket.write(Buffer.from([0x01, 0x80, 0, 0, 0, 0, ...more(255)]));
    await sleep(100);
    expect(raw.frames().length).toBe(1);
    raw.socket.write(Buffer.from(more(1)));
    expect(await raw.told).toMatchObject({ code: 1008 });
  });

  it("reads a page whose worker does not read: keeps 4 MiB, loses none, and hears its close at once", async () => {
    const small = await startEngineServer({ engines: [engines] });
    const hello = async (worker: string) =>
      helloFor({
        worker,
        ...(worker === "silent" ? {} : { package: "writers", build: writersBuild }),
        ticket: await small.ticket(),
      });
    const open = async (worker: string) => {
      const client = new Client(small.url);
      await client.opened();
      client.send(await hello(worker));
      await client.frame(0);
      return client;
    };
    const text = "a".repeat(1024 * 1024 - 100);
    const long = JSON.stringify({ jsonrpc: "2.0", method: "x", params: { text } });
    const page = await open("late");
    for (let i = 0; i < 3; i++) page.send(long);
    for (let i = 0; i < 90; i++) page.send(JSON.stringify({ jsonrpc: "2.0", method: "x" }));
    expect(await page.frame(1)).toBe("93");
    page.ws.close(1000);
    // It ends its worker behind what waits, and its connection stays, as a browser's does.
    const raw = new Raw(small.url);
    raw.send(1, await hello("silent"));
    await vi.waitFor(() => expect(raw.frames().length).toBe(1));
    for (let i = 0; i < 3; i++) raw.send(1, long);
    raw.send(8, Buffer.from([1000 >> 8, 1000 & 255]));
    const began = Date.now();
    await vi.waitFor(() => expect(small.sessions()).toBe(0), { timeout: 5000 });
    expect(Date.now() - began).toBeLessThan(2000);
    // A plain process that closed its stdin, but lives on, holds nothing up. (Of one in a real jail the
    // remote does not hear that, and it is as any worker that does not read.)
    const shut = await open("shut");
    await shut.frame(1);
    for (let i = 0; i < 6; i++) {
      shut.send(long);
      await sleep(300);
    }
    expect(shut.ws.readyState).toBe(WebSocket.OPEN);
    const full = await open("silent");
    for (let i = 0; i < 5; i++) full.send(long);
    expect(await full.closed).toEqual({ code: 4429, reason: "rate; retry=5" });
    await small.close();
  }, 15_000);

  it("keeps the place of a session that has ended until its connection is gone", async () => {
    const small = await startEngineServer({ engines: [engines], limits: { jails: 1 } });
    const hello = async () => helloFor({ worker: "silent", ticket: await small.ticket() });
    const raw = new Raw(small.url);
    raw.send(1, await hello());
    await vi.waitFor(() => expect(raw.frames().length).toBe(1));
    // The remote ends it for a binary frame. It reads no more, so what the remote holds for it stays.
    raw.socket.pause();
    raw.send(2, "x");
    await vi.waitFor(() => expect(small.sessions()).toBe(0));
    const next = new Client(small.url);
    await next.opened();
    next.send(await hello());
    expect(JSON.parse(await next.frame(0))).toMatchObject({ queued: 1 });
    await sleep(200);
    expect(next.frames.length).toBe(1);
    raw.socket.destroy();
    expect(JSON.parse(await next.frame(1))).toHaveProperty("session");
    await small.close();
  });

  const closes = (raw: Raw) => raw.send(8, Buffer.from([1000 >> 8, 1000 & 255]));
  /** What Linux holds for a page at the remote's side of its connection, if anything; other systems do not say. */
  const kept = async ({ socket }: Raw): Promise<string | undefined> => {
    const end = (port = 0) => `:${port.toString(16).toUpperCase().padStart(4, "0")}`;
    const lines = (await readFile("/proc/net/tcp", "utf8").catch(() => "")).split("\n");
    const [, , , , queues = "0:"] =
      lines
        .map((line) => line.trim().split(/\s+/))
        .find(
          ([, from, to]) =>
            from?.endsWith(end(socket.remotePort)) && to?.endsWith(end(socket.localPort)),
        ) ?? [];
    return /^0+:/.test(queues) ? undefined : queues;
  };
  /** Until the page's side is full: what is only on its way is confirmed within 200 ms. */
  const full = async (raw: Raw) => {
    if (process.platform !== "linux") return void (await sleep(600));
    for (let was: string | undefined, held: string | undefined; !held || held !== was; ) {
      await sleep(250);
      [was, held] = [held, await kept(raw)];
    }
  };
  it.each<[string, string, (raw: Raw) => void]>([
    ["that the remote ends", "much", (raw) => raw.send(2, "x")],
    ["whose worker ends", "ends", () => {}],
    ["whose page closes it", "much", closes],
    ["whose page ends its half of the connection", "much", (raw) => raw.socket.end()],
    ["whose page takes no answer to its pings", "much", (raw) => raw.send(9, "", { times: 90 })],
    [
      "whose page closes it and ends its half",
      "some",
      (raw) => {
        closes(raw);
        raw.socket.end();
      },
    ],
  ])(
    "frees the place of a session %s, and lets the system keep nothing for a page that does not read",
    async (_, worker, end) => {
      const small = await startEngineServer({
        engines: [engines],
        limits: { jails: 1 },
        constants: { closeMs: 500 },
      });
      const hello = async (id: string) =>
        helloFor({
          package: "writers",
          build: writersBuild,
          worker: id,
          ticket: await small.ticket(),
        });
      const raw = new Raw(small.url);
      raw.send(1, await hello(worker));
      // It stops reading before its worker writes.
      while (raw.frames().length === 0) await once(raw.socket, "data");
      raw.socket.pause();
      await full(raw);
      end(raw);
      const next = new Client(small.url);
      await next.opened();
      next.send(await hello("late"));
      const began = Date.now();
      await vi.waitFor(() => expect(next.frames.at(-1)).toContain('"session"'), { timeout: 4000 });
      expect(Date.now() - began).toBeLessThan(2000);
      // Its page still has the connection.
      expect(raw.socket.closed).toBe(false);
      expect(await kept(raw)).toBeUndefined();
      raw.socket.destroy();
      await small.close();
    },
  );

  it("resets a connection also while its own end is on its way to the system", async () => {
    const listener = createServer().listen(0, "127.0.0.1");
    await once(listener, "listening");
    const page = connect((listener.address() as AddressInfo).port, "127.0.0.1").pause();
    page.on("error", () => {});
    const [ours] = (await once(listener, "connection")) as [Socket];
    ours.end("x");
    expect(reset(ours)).toBe(false);
    // `once` fails for an error, which is what Node has for a reset that came too early.
    await once(ours, "close");
    page.destroy();
    listener.close();
    // With TLS that end may wait for a page that does not read: it has nobody at the other side here.
    const [near] = duplexPair();
    const secure = new TLSSocket(near);
    secure.end();
    expect([secure.writableEnded, secure.writableFinished, secure.writableLength]).toEqual([
      true,
      false,
      0,
    ]);
    expect([reset(secure), secure.destroyed]).toEqual([true, true]);
  });

  it("makes a worker wait for its page also when its messages have nothing in them", async () => {
    const small = await startEngineServer({
      engines: [engines],
      constants: { shareBurstMs: 1e6 },
    });
    // The remote's side of the connection sends nothing on: all of it waits there.
    const { send } = WebSocket.prototype;
    let page: WebSocket | undefined;
    vi.spyOn(WebSocket.prototype, "send").mockImplementation(function (
      this: WebSocket,
      ...asked: unknown[]
    ) {
      if (!page) (this as unknown as { _socket: Socket })._socket.cork();
      page = this;
      Reflect.apply(send, this, asked);
    });
    const raw = new Raw(small.url);
    const empty = { worker: "empty", package: "writers", build: writersBuild };
    raw.send(1, await helloFor({ ...empty, ticket: await small.ticket() }));
    await vi.waitFor(() => expect(page?.bufferedAmount).toBeGreaterThan(1000));
    await sleep(300);
    // Two bytes each: one piece of a pipe brings some 3,100 of them.
    expect(page?.bufferedAmount).toBeLessThan(16 * 1024);
    vi.restoreAllMocks();
    raw.socket.destroy();
    await small.close();
  });

  it("relays no more of a reader whose workers' output took its share of the thread, in any of its sessions", async () => {
    // A share that the first piece uses up, and that does not come back.
    const small = await startEngineServer({
      engines: [engines],
      limits: { jails: 3 },
      constants: { shareMsPerSecond: 0, shareBurstMs: 1e-6, packetMs: 0 },
    });
    const open = async (worker: string, subject: string) => {
      const client = new Client(small.url);
      await client.opened();
      const writer = worker in writers ? { package: "writers", build: writersBuild } : {};
      client.send(await helloFor({ worker, ...writer, ticket: await small.ticket({ subject }) }));
      await client.frame(0);
      return client;
    };
    const flood = await open("empty", "a");
    await flood.frame(1);
    const same = await open("empty", "a");
    await sleep(300);
    // One piece of a pipe, 64 KiB, holds some 3,100 of them.
    expect(flood.frames.length).toBeLessThan(4000);
    expect(same.frames.length).toBe(1);
    const other = await open("stdio", "b");
    other.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }));
    expect(JSON.parse(await other.frame(1))).toMatchObject({ id: 1 });
    flood.ws.close(1000);
    await vi.waitFor(() => expect(small.sessions()).toBe(2));
    await small.close();
  });

  it("loses nothing of an output that had to wait, though its worker has ended", async () => {
    let ended: SessionEvent | undefined;
    const small = await startEngineServer({
      engines: [engines],
      constants: { shareMsPerSecond: 20, shareBurstMs: 0.1 },
      log: (event) => {
        if (event.event === "session") ended = event;
      },
    });
    const client = new Client(small.url);
    await client.opened();
    const count = { package: "writers", build: writersBuild, worker: "count" };
    client.send(await helloFor({ ...count, ticket: await small.ticket() }));
    expect(await client.closed).toEqual({ code: 4500, reason: "exited" });
    expect(client.frames.slice(1).map(Number)).toEqual(Array.from({ length: 10_000 }, (_, i) => i));
    await small.close();
    expect(ended).toMatchObject({ stderrBytes: 300_000 });
  }, 20_000);

  it("closes a frame over the size with 1009, and the log says so, also before a hello", async () => {
    const lines: LogEvent[] = [];
    const small = await startEngineServer({
      engines: [engines],
      constants: { upBytes: 1024 },
      log: (line) => lines.push(line),
    });
    const early = new Client(small.url);
    await early.opened();
    early.send("x".repeat(2048));
    expect((await early.closed).code).toBe(1009);
    const client = new Client(small.url);
    await client.opened();
    client.send(
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker: "silent",
        ticket: await small.ticket(),
      }),
    );
    await client.frame(0);
    client.send("x".repeat(2048));
    expect((await client.closed).code).toBe(1009);
    await small.close();
    expect(lines.filter((line) => "code" in line)).toMatchObject([
      { event: "refused", code: 1009, reason: "protocol" },
      { event: "session", code: 1009, reason: "" },
    ]);
  });
});

describe("the sandbox that contains nothing", () => {
  it("is refused beyond loopback", async () => {
    await expect(
      listen({ engines: [engines], origins: [], sandbox: unsafeProcess(), host: "0.0.0.0" }),
    ).rejects.toThrow(/loopback only/);
    await expect(
      listen({ engines: [engines], origins: [], sandbox: unsafeProcess(), host: "example.org" }),
    ).rejects.toThrow(/loopback only/);
  });

  it("hands the requests that are not the remote's to a fallback", async () => {
    const beside = await listen({
      engines: [engines],
      origins: [],
      sandbox: unsafeProcess(),
      fallback: (_request, response) => response.writeHead(200).end("a page"),
    });
    try {
      const http = `http${beside.url.slice(2)}`;
      expect(await (await fetch(`${http}page.html`)).text()).toBe("a page");
      expect((await fetch(`${http}info`)).headers.get("content-type")).toBe("application/json");
    } finally {
      await beside.close();
    }
  });

  it("takes no proxy: a request that says it was forwarded is refused, and so is trustedProxies", async () => {
    for (const header of ["X-Forwarded-For", "Forwarded"]) {
      const client = new Client(server.url, { headers: { [header]: "for=203.0.113.9" } });
      expect((await client.closed).code).toBe(-1);
    }
    await expect(
      listen({
        engines: [engines],
        origins: [],
        sandbox: unsafeProcess(),
        trustedProxies: ["127.0.0.1/32"],
      }),
    ).rejects.toThrow(/trustedProxies/);
  });

  it("is refused without a ticket secret", async () => {
    await expect(
      serveEngines({ engines: [engines], origins: [], sandbox: unsafeProcess(), tickets: "off" }),
    ).rejects.toThrow(/ticket secret/);
    await expect(
      serveEngines({
        engines: [engines],
        origins: [],
        sandbox: unsafeProcess(),
        tickets: { secret: new Uint8Array(32), required: false },
        publicUrl: "ws://127.0.0.1/",
      }),
    ).rejects.toThrow(/ticket secret/);
  });

  it("needs no other secret than its own: a client without the ticket cannot start a worker", async () => {
    const client = new Client(server.url);
    await client.opened();
    client.send(await helloFor({}, false));
    expect(await client.closed).toEqual({ code: 4401, reason: "ticket" });
  });
});

describe("setup", () => {
  it("refuses a ticket secret under 16 bytes", async () => {
    const tickets = { secret: new Uint8Array(2), required: true };
    const publicUrl = "ws://127.0.0.1/";
    await expect(
      serveEngines({
        engines: [engines],
        origins: [],
        sandbox: unsafeProcess(),
        tickets,
        publicUrl,
      }),
    ).rejects.toThrow(/16 bytes/);
    await expect(
      listen({ engines: [engines], origins: [], sandbox: unsafeProcess(), tickets }),
    ).rejects.toThrow(/16 bytes/);
  });

  it.each([
    ["required", /tickets is "off" or/],
    [{}, /tickets\.secret is a Uint8Array/],
    [{ secret: "0123456789abcdef0123456789abcdef" }, /tickets\.secret is a Uint8Array/],
  ])("refuses tickets that hold no key, %j, and says which part", async (tickets, why) => {
    await expect(
      serveEngines({
        engines: [engines],
        origins: [],
        sandbox: unsafeProcess(),
        tickets: tickets as unknown as Tickets,
        publicUrl: "ws://127.0.0.1/",
      }),
    ).rejects.toThrow(why);
  });

  it("listens once a jail can start, and not at all where none can", async () => {
    // A port that is free now.
    const probe = createServer().listen(0, "127.0.0.1");
    await once(probe, "listening");
    const { port } = probe.address() as AddressInfo;
    await new Promise((closed) => probe.close(closed));
    const reached = () =>
      new Promise<string>((resolve) => {
        const socket = connect(port, "127.0.0.1");
        socket.on("connect", () => resolve("open") ?? socket.destroy());
        socket.on("error", (error: NodeJS.ErrnoException) => resolve(String(error.code)));
      });
    const seen: string[] = [];
    const start = (fails: boolean) =>
      startEngineServer({
        engines: [engines],
        port,
        sandbox: {
          ...unsafeProcess(),
          prepare: async () => {
            seen.push(await reached());
            if (fails) throw new Error("no jail starts on this machine (exit 1): bwrap: …");
          },
        },
      });
    await expect(start(true)).rejects.toThrow(/no jail starts on this machine/);
    seen.push(await reached());
    const started = await start(false);
    seen.push(await reached());
    expect(seen).toEqual(["ECONNREFUSED", "ECONNREFUSED", "ECONNREFUSED", "open"]);
    await started.close();
  });

  it("tells the page that a jail did not start, and the log why", async () => {
    let failing: SessionEvent | undefined;
    const remote = await startEngineServer({
      engines: [engines],
      sandbox: {
        ...unsafeProcess(),
        spawn: () => Promise.reject(new Error("cannot set the limits of a jail's cgroup (EIO)")),
      },
      log: (event) => {
        if (event.event === "session") failing = event;
      },
    });
    const client = new Client(remote.url);
    await client.opened();
    client.send(await helloFor({ worker: "silent", ticket: await remote.ticket() }));
    expect(await client.closed).toEqual({ code: 4500, reason: "start" });
    await expect
      .poll(() => failing)
      .toMatchObject({ code: 4500, error: "cannot set the limits of a jail's cgroup (EIO)" });
    await remote.close();
  });

  it.each([
    [
      "of the page",
      "no pipe",
      (jail: Jail) => {
        jail.stdin.write = () => {
          throw new Error("no pipe");
        };
      },
    ],
    [
      "of its worker",
      "no piece",
      (jail: Jail) => {
        const piece = Buffer.from("Content-Length: 2\r\n\r\n{}");
        piece.subarray = () => {
          throw new Error("no piece");
        };
        const write = jail.stdin.write.bind(jail.stdin) as (frame: Uint8Array) => boolean;
        jail.stdin.write = ((frame: Uint8Array) => {
          // In a turn of its own, as a piece of a pipe comes, and not inside the page's message.
          setImmediate(() => jail.stdout.emit("data", piece));
          return write(frame);
        }) as typeof jail.stdin.write;
      },
    ],
  ])(
    "ends the one session over whose message %s its own program fails, and the log says why",
    async (_, why, breakIt) => {
      const lines: SessionEvent[] = [];
      const base = unsafeProcess();
      let broken = true;
      const remote = await startEngineServer({
        engines: [engines],
        sandbox: {
          ...base,
          // The first jail fails over a message.
          spawn: async (spec, limits) => {
            const jail = await base.spawn(spec, limits);
            if (broken) breakIt(jail);
            broken = false;
            return jail;
          },
        },
        log: (event) => {
          if (event.event === "session") lines.push(event);
        },
      });
      const open = async () => {
        const client = new Client(remote.url);
        await client.opened();
        client.send(await helloFor({ ticket: await remote.ticket() }));
        await client.frame(0);
        return client;
      };
      const [failing, other] = [await open(), await open()];
      const ask = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
      failing.send(ask);
      expect(await failing.closed).toEqual({ code: 1011, reason: "" });
      other.send(ask);
      expect(JSON.parse(await other.frame(1))).toMatchObject({ id: 1 });
      await remote.close();
      expect(lines[0]).toMatchObject({ code: 1011, error: why });
    },
  );

  it("tells the page that its hello could not be taken, and the log why", async () => {
    const lines: LogEvent[] = [];
    const remote = await serveEngines({
      engines: [engines],
      origins: [],
      sandbox: unsafeProcess(),
      tickets: { secret: new Uint8Array(32) },
      publicUrl: () => {
        throw new Error("no address yet");
      },
      log: (event) => {
        if (event.event === "refused") lines.push(event);
      },
    });
    const http = createHttpServer().listen(0, "127.0.0.1");
    http.on("upgrade", (request, socket, head) => remote.handleUpgrade(request, socket, head));
    await once(http, "listening");
    const client = new Client(`ws://127.0.0.1:${(http.address() as AddressInfo).port}/`);
    await client.opened();
    client.send(await helloFor());
    expect(await client.closed).toEqual({ code: 4500, reason: "start" });
    expect(lines).toMatchObject([
      { event: "refused", code: 4500, reason: "start", error: "no address yet" },
    ]);
    await remote.close();
    http.close();
  });

  it('refuses an origin of "*" and one that is not an origin', async () => {
    const sandbox = unsafeProcess();
    const tickets = { secret: new Uint8Array(32), required: true };
    const publicUrl = "ws://127.0.0.1/";
    await expect(
      serveEngines({ engines: [engines], origins: ["*"], sandbox, tickets, publicUrl }),
    ).rejects.toThrow(/refused/);
    await expect(
      serveEngines({
        engines: [engines],
        origins: ["https://example.org/"],
        sandbox,
        tickets,
        publicUrl,
      }),
    ).rejects.toThrow(/not an origin/);
  });

  it("gives its jails what their sandbox says they may use together, less its own", async () => {
    // A jail that puts its processes somewhere with limits of its own: `--cgroup`.
    const sandbox: Sandbox = {
      name: "limited",
      spawn: unsafeProcess().spawn,
      budget: async () => ({ memoryMiB: 1024, tasks: 300 }),
    };
    const remote = await serveEngines({
      engines: [engines],
      origins: [],
      sandbox,
      limits: { jails: 4 },
      tickets: "off",
    });
    expect(remote.status().limits).toMatchObject({ totalMemoryMiB: 832, totalPids: 236 });
    await remote.close();
  });

  it("warns once each of a proxy that trustedProxies does not name: at the start, and when one forwards", async () => {
    const warned = async (trustedProxies: string[]) => {
      const messages: string[] = [];
      const remote = await listen({
        engines: [engines],
        origins: [],
        sandbox: { name: "none", spawn: unsafeProcess().spawn },
        tickets: { secret: new Uint8Array(32) },
        publicUrl: "wss://example.org/remote/",
        trustedProxies,
        log: (event) => {
          if (event.event === "warning" && event.message.includes("trustedProxies"))
            messages.push(event.message);
        },
      });
      for (let i = 0; i < 2; i++) {
        const client = new Client(remote.url, { headers: { "X-Forwarded-For": "203.0.113.7" } });
        await client.opened();
        client.ws.close();
        await client.closed;
      }
      await remote.close();
      return messages;
    };
    expect(await warned([])).toEqual([
      expect.stringMatching(/^publicUrl is wss:/),
      expect.stringMatching(/^a connection from 127\.0\.0\.1 /),
    ]);
    expect(await warned(["127.0.0.1"])).toEqual([]);
  });

  it("holds a directory it was given relatively as an absolute path: a jail starts elsewhere", async () => {
    const found = await loadEngines([relative(process.cwd(), engines)]);
    expect([...found.values()].every((e) => isAbsolute(e.dir))).toBe(true);
    expect(found.size).toBe(3);
  });

  it("follows a link to an engine, names what it does not serve, and refuses a directory that has none", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-links-"));
    const name = `echo.${echoBuild}`;
    await symlink(join(engines, name), join(dir, name));
    await writeFile(join(dir, "README"), "");
    await mkdir(join(dir, "echo.old"));
    await symlink(join(dir, "nowhere"), join(dir, `echo.${"0".repeat(64)}`));
    const said: string[] = [];
    const found = await loadEngines([dir], { warn: (message) => said.push(message) });
    expect([...found.values()].map((e) => e.dir)).toEqual([await realpath(join(engines, name))]);
    expect(said).toEqual([
      `engines: ${dir}: not served, for a directory <id>.<build> is an engine: README, echo.${"0".repeat(64)}, echo.old`,
    ]);
    const none = (at: string) => expect(loadEngines([at])).rejects;
    await none(await mkdtemp(join(tmpdir(), "remote-empty-"))).toThrow(/holds no engine/);
    await none(echoFixture).toThrow(/holds no engine/);
    await none(await assembled(() => {})).toThrow(/a package's own directory/);
    await none(join(engines, name)).toThrow(/it is an engine itself/);
    await none(join(dir, "nowhere")).toThrow(/no directory that can be read \(ENOENT\)/);
  });

  it("refuses an engine whose command a jail would not have, naming both", async () => {
    const load = async (program: string, jailed = true) => {
      const out = await mkdtemp(join(tmpdir(), "remote-command-"));
      await writeEngine(await assembled(() => {}), out, { hosted: [program], closure });
      return loadEngines([out], { jailed });
    };
    const why = (text: string) => new RegExp(`echo\\..*worker server: the command ${text}`, "s");
    await expect(load("/bin/sh")).rejects.toThrow(why("/bin/sh is neither in its closure nor in"));
    await expect(load("node")).rejects.toThrow(why('"node" is not an absolute path'));
    await expect(load(`${closure[0]}/bin/nothing`)).rejects.toThrow(
      why(".* is not on this machine"),
    );
    expect((await load(process.execPath)).size).toBe(1);
    // Where no jail holds it, it has the machine's files.
    expect((await load("/bin/sh", false)).size).toBe(1);
  });

  it("loads an engine whose variant names a requirement this remote does not know, as a page does (D160)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-requires-"));
    const from = join(engines, `echo.${echoBuild}`);
    const manifest = JSON.parse(await readFile(join(from, "manifest.json"), "utf8"));
    manifest.workers[0].variants[0].requires = ["gpu"];
    const bytes = JSON.stringify(manifest);
    const build = await sha256Hex(new TextEncoder().encode(bytes));
    const name = `echo.${build}`;
    await cp(from, join(dir, name), { recursive: true });
    await writeFile(join(dir, name, "manifest.json"), bytes);
    const spec = JSON.parse(await readFile(join(dir, name, "remote.json"), "utf8"));
    await writeFile(join(dir, name, "remote.json"), JSON.stringify({ ...spec, build }));
    expect([...(await loadEngines([dir])).keys()]).toEqual([name]);
  });

  it("refuses an engine whose manifest is not its build", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-bad-"));
    await cp(join(engines, `echo.${echoBuild}`), join(dir, `echo.${echoBuild}`), {
      recursive: true,
    });
    await writeFile(join(dir, `echo.${echoBuild}`, "manifest.json"), "{}");
    await expect(startEngineServer({ engines: [dir] })).rejects.toThrow(
      /not the directory's build/,
    );
  });

  it("refuses at start an engine whose worker binds the root, naming the engine", async () => {
    const dir = await mkdtemp(join(tmpdir(), "remote-root-"));
    const name = `echo.${echoBuild}`;
    await cp(join(engines, name), join(dir, name), { recursive: true });
    const file = join(dir, name, "remote.json");
    const spec = JSON.parse(await readFile(file, "utf8")) as {
      workers: Record<string, { closure: string[] }>;
    };
    for (const worker of Object.values(spec.workers)) worker.closure = ["/"];
    await writeFile(file, JSON.stringify(spec));
    await expect(loadEngines([dir])).rejects.toThrow(new RegExp(`${name}/remote.json`));
  });

  it("refuses an engine whose closure entry is a symlink out of the store, naming the engine", async () => {
    const store = await mkdtemp(join(tmpdir(), "remote-store-"));
    const hash = (c: string) => c.repeat(32);
    await symlink("/", join(store, `${hash("a")}-link`));
    await mkdir(join(store, `${hash("b")}-real`));
    const withClosure = async (entry: string) => {
      const dir = await mkdtemp(join(tmpdir(), "remote-link-"));
      const name = `echo.${echoBuild}`;
      await cp(join(engines, name), join(dir, name), { recursive: true });
      const file = join(dir, name, "remote.json");
      const spec = JSON.parse(await readFile(file, "utf8")) as {
        workers: Record<string, { closure: string[] }>;
      };
      for (const worker of Object.values(spec.workers)) worker.closure = [entry];
      await writeFile(file, JSON.stringify(spec));
      return { dir, name };
    };
    const link = await withClosure(`/nix/store/${hash("a")}-link`);
    await expect(loadEngines([link.dir], { storeRoot: store })).rejects.toThrow(
      new RegExp(`${link.name}/remote.json.*closure`, "s"),
    );
    const real = await withClosure(`/nix/store/${hash("b")}-real`);
    expect((await loadEngines([real.dir], { storeRoot: store })).size).toBe(1);
    // The operator's mount list: the entry itself, or a path above it, admits it; another does not.
    const storeDir = await realpath(store);
    const entry = join(storeDir, `${hash("b")}-real`);
    expect((await loadEngines([real.dir], { storeRoot: store, mounts: [entry] })).size).toBe(1);
    await mkdir(join(storeDir, `${hash("c")}-other`));
    const either = [join(storeDir, `${hash("c")}-other`), entry];
    expect((await loadEngines([real.dir], { storeRoot: store, mounts: either })).size).toBe(1);
    await expect(
      loadEngines([real.dir], { storeRoot: store, mounts: [join(storeDir, `${hash("c")}-other`)] }),
    ).rejects.toThrow(new RegExp(`${real.name}/remote.json.*outside the mount list`, "s"));
  });

  it("refuses a mount list entry that is not a plain absolute path on disk, naming it", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "remote-mounts-")));
    await mkdir(join(dir, "real"));
    await symlink("/", join(dir, "planted"));
    await symlink(join(dir, "real"), join(dir, "through"));
    for (const [entry, why] of [
      ["relative/path", "is not an absolute path"],
      [`${dir}/real/`, "is not an absolute path"],
      [`${dir}/real/../real`, "is not an absolute path"],
      [`${dir}//real`, "is not an absolute path"],
      [`${dir}/real\0`, "holds a NUL"],
      ["/", "is the whole file system"],
      [`${dir}/missing`, "does not exist"],
      [`${dir}/planted`, "is or passes through a symlink (it resolves to /)"],
      [`${dir}/through`, "is or passes through a symlink"],
    ] as const)
      await expect(checkMounts([entry]), entry).rejects.toThrow(
        `mounts: ${JSON.stringify(entry)} ${why}`,
      );
    await expect(checkMounts([])).rejects.toThrow("the list is empty");
    expect(await checkMounts([`${dir}/real`])).toEqual([`${dir}/real`]);
  });

  it("never runs more jails than it has places, and after a drain none, each session with its line", async () => {
    let [alive, most] = [0, 0];
    let sessions = 0;
    const base = unsafeProcess();
    /** Jails that take their time to start and to end. */
    const slow: Sandbox = {
      ...base,
      spawn: async (spec, limits) => {
        most = Math.max(most, ++alive);
        await sleep(50);
        const jail = await base.spawn(spec, limits);
        const kill = async () => {
          await jail.kill();
          await sleep(50);
          alive--;
        };
        let killed: Promise<void> | undefined;
        return { ...jail, kill: () => (killed ??= kill()) };
      },
    };
    const { remote, ...listening } = await listen({
      engines: [engines],
      origins: [],
      limits: { jails: 1, sessionsPerClient: 8 },
      sandbox: slow,
      log: (event) => {
        if (event.event === "session") sessions++;
      },
    });
    const open = async () => {
      const client = new Client(listening.url);
      await client.opened();
      client.send(await helloFor({ worker: "silent", ticket: await listening.ticket() }));
      return client;
    };
    const first = await open();
    await first.frame(0);
    const second = await open();
    expect(JSON.parse(await second.frame(0))).toMatchObject({ queued: 1 });
    first.ws.close();
    // It leaves while its jail starts.
    await expect.poll(() => sessions, { interval: 5 }).toBe(1);
    second.ws.close();
    const third = await open();
    await third.frame(0);
    await remote.drain({ waitSeconds: 0 });
    expect([alive, most, sessions]).toEqual([0, 1, 3]);
    await listening.close();
  }, 20_000);

  it("closing the remote ends an open session with 1001", async () => {
    const draining = await startEngineServer({ engines: [engines] });
    const open = new Client(draining.url);
    await open.opened();
    open.send(
      JSON.stringify({
        paidia: 1,
        package: "native",
        build: nativeBuild,
        worker: "silent",
        ticket: await draining.ticket(),
      }),
    );
    await open.frame(0);
    expect(draining.sessions()).toBe(1);
    await draining.close();
    expect((await open.closed).code).toBe(1001);
  });
});

describe("the limits the supervisor enforces from outside", () => {
  const hello = async (remote: { ticket(): Promise<string> }, worker: string) =>
    JSON.stringify({
      paidia: REMOTE_PROTOCOL,
      package: "native",
      build: nativeBuild,
      worker,
      ticket: await remote.ticket(),
    });

  /** A remote whose sandbox reports the CPU time `cpu(ms since start)` gives, and `runnable`. */
  async function limited(cpu: (ms: number) => number, limits: object, runnable = false) {
    const base = unsafeProcess();
    const remote = await startEngineServer({
      engines: [engines],
      limits,
      constants: { monitorMs: 40 },
      sandbox: {
        ...base,
        spawn: async (spec, jailLimits) => {
          const started = Date.now();
          const jail = await base.spawn(spec, jailLimits);
          return {
            ...jail,
            usage: async () => ({ cpuMs: cpu(Date.now() - started), memoryBytes: 0 }),
            runnable: async () => runnable,
          };
        },
      },
    });
    const client = new Client(remote.url);
    await client.opened();
    client.send(await hello(remote, "silent"));
    return { remote, client };
  }

  it("ends a jail that burns a CPU for busySeconds without a frame (4507 time)", async () => {
    const { remote, client } = await limited((ms) => ms, { defaults: { busySeconds: 1 } });
    expect(await client.closed).toEqual({ code: 4507, reason: "time" });
    await remote.close();
  }, 15_000);

  it("ends a jail that always asks for a CPU and gets a quarter of one, once it used busySeconds of CPU time (4507 time)", async () => {
    let used = 0;
    const quarter = (ms: number) => {
      used = ms / 4;
      return used;
    };
    const { remote, client } = await limited(quarter, { defaults: { busySeconds: 1 } }, true);
    expect(await client.closed).toEqual({ code: 4507, reason: "time" });
    expect(used).toBeGreaterThanOrEqual(1000);
    await remote.close();
  }, 15_000);

  it.each([
    ["is idle", 0],
    ["uses a quarter of a CPU and sleeps in between", 0.25],
  ])(
    "leaves alone a jail that %s",
    async (_, share) => {
      const { remote, client } = await limited((ms) => share * ms, {
        defaults: { busySeconds: 1 },
      });
      await client.frame(0);
      await new Promise((r) => setTimeout(r, 1500));
      expect(client.ws.readyState).toBe(client.ws.OPEN);
      client.ws.close();
      await client.closed;
      await remote.close();
    },
    15_000,
  );

  it("ends a session over its CPU budget (4507 cpu)", async () => {
    const { remote, client } = await limited((ms) => ms * 100, { defaults: { cpuSeconds: 1 } });
    expect(await client.closed).toEqual({ code: 4507, reason: "cpu" });
    await remote.close();
  }, 15_000);

  it("ends a session whose output stays over the rate (4507 output)", async () => {
    const remote = await startEngineServer({
      engines: [engines],
      constants: { outputPerSecondBytes: 1000, outputBurstBytes: 2000 },
    });
    const client = new Client(remote.url);
    await client.opened();
    client.send(await hello(remote, "stdio"));
    await client.frame(0);
    // The fixture answers each request: ask often, but under the frame rate.
    const method = "completionItem/resolve";
    const ask = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { label: "" } });
    const asking = setInterval(() => {
      if (client.ws.readyState === client.ws.OPEN) client.send(ask);
    }, 12);
    const closed = await client.closed;
    clearInterval(asking);
    await remote.close();
    expect(closed).toEqual({ code: 4507, reason: "output" });
  }, 20_000);
});

describe("wire version 2: lowered limits, floors, maintenance (D93)", () => {
  const hello2 = async (remote: { ticket(): Promise<string> }, over: object = {}) =>
    JSON.stringify({
      paidia: 2,
      package: "native",
      build: nativeBuild,
      worker: "silent",
      ticket: await remote.ticket(),
      ...over,
    });

  /** A remote that records the limits each jail was started with. */
  async function recording(options: { limits?: object }) {
    const base = unsafeProcess();
    const seen: Record<string, number>[] = [];
    const remote = await listen({
      engines: [engines],
      origins: [],
      // Not `unsafe`, so that the welcome states the limits a jail would have.
      tickets: { secret: new Uint8Array(32), required: true },
      sandbox: {
        ...base,
        unsafe: false,
        spawn: async (spec, jailLimits) => {
          seen.push({ ...jailLimits });
          return base.spawn(spec, jailLimits);
        },
      },
      ...options,
    });
    return { remote, seen };
  }

  const welcomeOf = async (client: Client) =>
    JSON.parse(await client.frame(0)) as {
      paidia: number;
      limits: Record<string, number>;
    };

  it("picks .2 when offered both, .1 when only that is offered", async () => {
    const both = new Client(server.url, { protocols: ["paidia-remote.2", "paidia-remote.1"] });
    await both.opened();
    expect(both.ws.protocol).toBe("paidia-remote.2");
    both.ws.close();
    await both.closed;
    const old = new Client(server.url, { protocols: ["paidia-remote.1"] });
    await old.opened();
    expect(old.ws.protocol).toBe("paidia-remote.1");
    old.ws.close();
    await old.closed;
  });

  it("states no jail limit in the welcome of a sandbox that enforces none", async () => {
    const plain = new Client(server.url, { protocols: ["paidia-remote.2"] });
    await plain.opened();
    plain.send(await hello2(server));
    const welcome = await welcomeOf(plain);
    expect(welcome.limits).toHaveProperty("idleSeconds");
    expect(welcome.limits).not.toHaveProperty("memoryMiB");
    expect(welcome.limits).not.toHaveProperty("cpuSeconds");
    plain.ws.close();
    await plain.closed;
  });

  it("refuses a hello whose version is not the handshake's, and limits in a version 1 hello", async () => {
    const one = new Client(server.url, { protocols: ["paidia-remote.1"] });
    await one.opened();
    one.send(await hello2(server, { paidia: 2 }));
    expect(await one.closed).toEqual({ code: 4400, reason: "bad-hello" });
    const limited = new Client(server.url, { protocols: ["paidia-remote.1"] });
    await limited.opened();
    limited.send(await hello2(server, { paidia: 1, limits: { memoryMiB: 64 } }));
    expect(await limited.closed).toEqual({ code: 4400, reason: "bad-hello" });
    const two = new Client(server.url, { protocols: ["paidia-remote.2"] });
    await two.opened();
    two.send(await hello2(server, { paidia: 1 }));
    expect(await two.closed).toEqual({ code: 4400, reason: "bad-hello" });
  });

  it("lowers a limit at the page's request and says what applies; never raises one", async () => {
    const { remote, seen } = await recording({
      limits: { defaults: { memoryMiB: 256, wallSeconds: 100 }, caps: { memoryMiB: 512 } },
    });
    const low = new Client(remote.url, { protocols: ["paidia-remote.2"] });
    await low.opened();
    low.send(await hello2(remote, { limits: { memoryMiB: 64, cpuSeconds: 3, wallSeconds: 20 } }));
    const welcome = await welcomeOf(low);
    expect(welcome.paidia).toBe(2);
    expect(welcome.limits).toMatchObject({ memoryMiB: 64, cpuSeconds: 3, wallSeconds: 20 });
    expect(seen[0]).toMatchObject({ memoryMiB: 64, cpuSeconds: 3, wallSeconds: 20 });
    low.ws.close();
    await low.closed;
    // A request above the engine's value (its default here) or the cap changes nothing.
    const high = new Client(remote.url, { protocols: ["paidia-remote.2"] });
    await high.opened();
    high.send(await hello2(remote, { limits: { memoryMiB: 4096, wallSeconds: 100_000 } }));
    const raised = await welcomeOf(high);
    expect(raised.limits).toMatchObject({ memoryMiB: 256, wallSeconds: 100 });
    expect(seen[1]).toMatchObject({ memoryMiB: 256, wallSeconds: 100 });
    high.ws.close();
    await high.closed;
    await remote.close();
  }, 20_000);

  it("holds a limit at the operator's floor, and a version 1 welcome says nothing of limits", async () => {
    const { remote, seen } = await recording({
      // A field set to undefined keeps its default, as the schema reads it.
      limits: { floors: { memoryMiB: 128, wallSeconds: 30 }, caps: { cpuSeconds: undefined } },
    });
    const low = new Client(remote.url, { protocols: ["paidia-remote.2"] });
    await low.opened();
    low.send(await hello2(remote, { limits: { memoryMiB: 16, wallSeconds: 1 } }));
    const welcome = await welcomeOf(low);
    expect(welcome.limits).toMatchObject({ memoryMiB: 128, wallSeconds: 30 });
    expect(seen[0]).toMatchObject({
      memoryMiB: 128,
      wallSeconds: 30,
      cpuSeconds: 300,
      diskMiB: 64,
    });
    low.ws.close();
    await low.closed;
    const old = new Client(remote.url, { protocols: ["paidia-remote.1"] });
    await old.opened();
    old.send(await hello2(remote, { paidia: 1 }));
    const first = await welcomeOf(old);
    expect(first.paidia).toBe(1);
    expect(first.limits).not.toHaveProperty("memoryMiB");
    old.ws.close();
    await old.closed;
    await remote.close();
  }, 20_000);

  it("gives a jail the processes its engine states up to the cap, and refuses a need above it (4507 processes)", async () => {
    const started = async (
      remote: Awaited<ReturnType<typeof recording>>["remote"],
      worker: string,
    ) => {
      const client = new Client(remote.url, { protocols: ["paidia-remote.2"] });
      await client.opened();
      client.send(await hello2(remote, { worker }));
      return client;
    };
    const raised = await recording({ limits: { caps: { pids: 1024 } } });
    for (const worker of ["threaded", "silent"]) {
      const client = await started(raised.remote, worker);
      await welcomeOf(client);
      client.ws.close();
      await client.closed;
    }
    expect(raised.seen.map((jail) => jail["pids"])).toEqual([1024, 128]);
    await raised.remote.close();
    const capped = await recording({});
    const refused = await started(capped.remote, "threaded");
    expect(await refused.closed).toEqual({ code: 4507, reason: "processes" });
    expect(capped.seen).toEqual([]);
    await capped.remote.close();
  }, 20_000);

  it("fails at start when a floor is above its cap, or is no limit of a jail", async () => {
    await expect(
      listen({
        engines: [engines],
        origins: [],
        sandbox: unsafeProcess(),
        limits: { caps: { memoryMiB: 64 }, floors: { memoryMiB: 128 } },
      }),
    ).rejects.toThrow(/floors\.memoryMiB \(128\) is above its cap limits\.caps\.memoryMiB \(64\)/);
    await expect(
      listen({
        engines: [engines],
        origins: [],
        sandbox: unsafeProcess(),
        limits: { floors: { cpus: 1 } as never },
      }),
    ).rejects.toThrow("limits.floors.cpus: unexpected key");
  });

  it("in maintenance refuses a new hello with 4503 and a retry time, and lets running sessions finish", async () => {
    const remote = await startEngineServer({ engines: [engines] });
    const running = new Client(remote.url, { protocols: ["paidia-remote.2"] });
    await running.opened();
    running.send(await hello2(remote));
    await running.frame(0);
    const info = async () =>
      (await (await fetch(`${remote.url.replace("ws:", "http:")}info`)).json()) as {
        maintenance?: boolean;
      };
    expect((await info()).maintenance).toBeUndefined();
    remote.setMaintenance(true);
    expect((await info()).maintenance).toBe(true);
    const refused = new Client(remote.url, { protocols: ["paidia-remote.2"] });
    expect(await refused.closed).toEqual({ code: 4503, reason: "maintenance; retry=30" });
    // The running session still works, and a version 1 page is refused the same way.
    expect(running.ws.readyState).toBe(running.ws.OPEN);
    const old = new Client(remote.url, { protocols: ["paidia-remote.1"] });
    expect((await old.closed).code).toBe(4503);
    remote.setMaintenance(false);
    const again = new Client(remote.url, { protocols: ["paidia-remote.2"] });
    await again.opened();
    again.send(await hello2(remote));
    await again.frame(0);
    expect(remote.sessions()).toBe(2);
    await remote.close();
  }, 20_000);
});
