// SPDX-License-Identifier: AGPL-3.0-or-later
/** `paidia-remote`, as a terminal runs it: its options, a remote's whole life in its log, and the commands that control it. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import WebSocket from "ws";
import {
  type RemoteWorker,
  sha256Hex,
  signRemoteTicket,
  verifyRemoteTicket,
  workerBuild,
} from "../protocol/index.ts";
import { run, serve } from "./commands.ts";
import type { LogEvent } from "./log.ts";
import type { RemoteStatus } from "./server.ts";
import type { Settings } from "./settings.ts";

/** Runs a command line to its end. */
async function call(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (t) => out.push(t), err: (t) => err.push(t) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const temporary = (name: string) => mkdtemp(join(tmpdir(), `${name}-`));

/** A program that keeps a connection to a port while it lives: the system closes that when it ends, and no sooner. */
const holds = (port: number) =>
  `require("node:net").connect(${port}, "127.0.0.1").on("error", () => {}); setTimeout(() => process.exit(), 30000)`;

const NATIVE = join(import.meta.dirname, "../build/native-cli.ts");

/**
 * A directory with one engine, `toy`: `idle` runs until it is ended, `crash` ends at once, and
 * `exec` (`paidia worker exec`) runs a program which, given a port, keeps a connection to it while
 * it lives, half a minute at most.
 */
async function toy(port = 0): Promise<{ engines: string; build: string }> {
  const script = (code: string): RemoteWorker => ({
    command: [process.execPath, "-e", code],
    closure: [],
  });
  const workers = {
    idle: script('process.stderr.write("a reader said this"); setInterval(() => {}, 1000)'),
    crash: script(
      'process.stderr.write("x".repeat(10240) + "\\nno such library"); process.exitCode = 1',
    ),
    exec: {
      command: [
        ...[process.execPath, NATIVE, "worker", "exec", "{engine}", "exec", "--file", "main.txt"],
        ...["--step", `run=${JSON.stringify([process.execPath, "-e", holds(port)])}`],
      ],
      closure: [],
    },
  };
  const manifest = JSON.stringify({
    manifest: 1,
    id: "toy",
    aliases: [],
    extensions: [],
    examples: [],
    name: "Toy",
    version: "1",
    license: "0BSD",
    grammar: { path: "g.json", scopeName: "source.toy" },
    outputs: [{ id: "run", title: "Run", triggers: ["run"], kinds: ["text/plain"] }],
    workers: await Promise.all(
      Object.entries(workers).map(async ([id, entry]) => ({
        id,
        serves: id === "exec" ? ["outputs"] : [],
        variants: [],
        remote: { build: await workerBuild(entry) },
      })),
    ),
  });
  const build = await sha256Hex(manifest);
  const engines = await temporary("toy");
  const dir = join(engines, `toy.${build}`);
  await mkdir(dir);
  await writeFile(join(dir, "manifest.json"), manifest);
  await writeFile(
    join(dir, "remote.json"),
    JSON.stringify({ remote: 1, id: "toy", build, workers }),
  );
  return { engines, build };
}

/** A remote as the command runs it, until `stop`; what it printed, and its log. */
async function running(settings: Settings, site?: string) {
  const out: string[] = [];
  const lines: string[] = [];
  let stop = () => {};
  const code = serve(
    settings,
    site,
    { out: (t) => out.push(t), err: (t) => lines.push(t) },
    () => ({
      asked: new Promise((resolve) => (stop = resolve)),
      again: new Promise(() => {}),
    }),
  );
  const log = () => lines.map((line) => JSON.parse(line) as LogEvent);
  await Promise.race([code, expect.poll(() => lines.length, { timeout: 5000 }).toBeGreaterThan(0)]);
  const [start] = log();
  if (start?.event !== "start") throw new Error(lines.join("\n"));
  return {
    out,
    log,
    start,
    stop() {
      stop();
      return code;
    },
  };
}

/** Opens a session and waits for the first frame or the close. */
async function session(url: string, hello: object): Promise<WebSocket> {
  const socket = new WebSocket(url, ["paidia-remote.2"], { origin: "https://example.org" });
  socket.on("open", () => socket.send(JSON.stringify({ paidia: 2, package: "toy", ...hello })));
  await new Promise((resolve) => {
    socket.once("message", resolve);
    socket.once("close", resolve);
  });
  return socket;
}

describe("the command line", () => {
  it("prints its help and its version", async () => {
    const help = await call("--help");
    expect(help.code).toBe(0);
    for (const word of [
      "--config <file>",
      "--tickets required|optional|off",
      "maintenance",
      "drain",
    ])
      expect(help.out).toContain(word);
    expect((await call("--version")).out).toMatch(/^\d+\.\d+\.\d+/);
    expect((await call("drain", "--help")).out).toContain("--wait-seconds");
  });

  it.each([
    [[], "names no directory of engines"],
    [["statsu"], "statsu is no command and no directory of engines"],
    [["e", "--port", "1"], "Unknown option '--port'"],
    [["e", "--tickets", "of"], "--tickets: "],
    [["e", "--stop-seconds", "5s"], "--stop-seconds: expected a finite number"],
    [["maintenance", "maybe"], "maintenance takes on or off"],
    [["drain", "--wait-seconds", "5s"], "--wait-seconds takes a whole number, not 5s"],
  ])(
    "answers a line it cannot take, %j, with the reason and the usage, exit 2",
    async (argv, why) => {
      const { code, err } = await call(...(argv as string[]));
      expect(code).toBe(2);
      expect(err.split("\n")[0]).toContain(why);
      expect(err).toContain("\nusage: paidia-remote");
    },
  );

  it("does not start until it is told who may start an engine: exit 1, naming both ways", async () => {
    const { code, err } = await call(await temporary("engines"));
    expect(code).toBe(1);
    expect(err).toContain("--ticket-secret-file");
    expect(err).toContain("--tickets off");
  });

  it("checks a file without the engines and the secrets it names", async () => {
    const file = join(await temporary("config"), "remote.json");
    const check = async (settings: object) => {
      await writeFile(file, JSON.stringify(settings));
      return call("--config", file, "--check-config");
    };
    const good = { engines: ["/nowhere"], ticketSecretFile: "/nowhere/secret" };
    expect(await check(good)).toEqual({ code: 0, out: "", err: "" });
    expect(await check({ ...good, listen: "8081" })).toMatchObject({
      code: 1,
      err: expect.stringContaining(`${file}: listen: "8081" is not <host>:<port>`),
    });
    expect(await check({ ...good, orgins: [] })).toMatchObject({
      code: 1,
      err: `${file}: orgins: unexpected key`,
    });
    // An option wins over the file; one given several times is the whole list.
    await writeFile(file, JSON.stringify({ ...good, origins: ["not an origin"] }));
    const both = ["--origin", "https://a.example", "--origin", "https://b.example"];
    expect((await call("--config", file, "--check-config", ...both)).code).toBe(0);
  });
});

describe("a remote that runs", () => {
  it("logs its start, a refusal, each session and its stop: one JSON object a line, with event and time", async () => {
    const { engines, build } = await toy();
    const remote = await running({
      engines: [engines],
      jail: "unsafe-process",
      listen: "127.0.0.1:0",
      origins: ["https://example.org"],
      limits: { jails: 4, totalMemoryMiB: 1100, sessionsPerClient: 8 },
    });
    const { listen, publicUrl } = remote.start;
    expect(remote.out).toEqual([
      `listening ${listen}`,
      expect.stringMatching(/^secret [0-9a-f]{64}$/),
    ]);
    const secret = Buffer.from((remote.out[1] as string).slice("secret ".length), "hex");
    const ticket = () => signRemoteTicket(secret, { ttlSeconds: 60, audience: publicUrl });
    await session(listen, { build, worker: "idle" });
    await session(listen, { build, worker: "idle", ticket: await ticket() }).then((s) => s.close());
    await session(listen, { build, worker: "crash", ticket: await ticket() });
    await expect.poll(() => remote.log().length, { timeout: 5000 }).toBe(4);
    expect(await remote.stop()).toBe(0);
    const log = remote.log();
    for (const event of log) expect(new Date(event.time).toISOString()).toBe(event.time);
    expect(log.map(({ event }) => event)).toEqual([
      "start",
      "refused",
      "session",
      "session",
      "stop",
    ]);
    expect(log[0]).toMatchObject({
      jail: "unsafe-process",
      tickets: "required",
      engines: [`toy.${build}`],
      fit: { [`toy.${build}`]: 2 },
    });
    expect(log[1]).toMatchObject({
      code: 4401,
      reason: "ticket",
      ticket: "missing",
      worker: "idle",
    });
    // What an engine wrote for a reader stays out of the log; what a worker said that did not start is in it.
    const ended = log.filter((event) => event.event === "session");
    const idle = ended.find((event) => event.worker === "idle");
    expect(idle).not.toHaveProperty("stderr");
    const crash = ended.find((event) => event.worker === "crash");
    expect(crash).toMatchObject({ code: 4500, reason: "start", stderrBytes: 10256 });
    // The end of it: a program that fails says why last.
    expect(crash?.stderr).toMatch(/^x{4080}\nno such library$/);
  }, 20_000);

  it("is watched and drained by the same command", async () => {
    const { engines, build } = await toy();
    const controlSocket = join(await temporary("control"), "control.sock");
    const remote = await running({
      engines: [engines],
      jail: "unsafe-process",
      listen: "127.0.0.1:0",
      origins: ["https://example.org"],
      controlSocket,
      logStderr: true,
      limits: {
        jails: 1,
        queuePlaces: 1,
        sessionsPerClient: 8,
        totalMemoryMiB: 524,
        totalPids: 256,
      },
    });
    const secret = Buffer.from((remote.out[1] as string).slice("secret ".length), "hex");
    const { listen, publicUrl: audience } = remote.start;
    const open = async () =>
      session(listen, {
        build,
        worker: "idle",
        ticket: await signRemoteTicket(secret, { ttlSeconds: 60, audience }),
      });
    const at = ["--socket", controlSocket];
    const status = async () =>
      JSON.parse((await call("status", "--json", ...at)).out) as RemoteStatus;
    // One runs, one waits, the third is refused.
    await open();
    await open();
    await open();
    expect(await status()).toMatchObject({
      maintenance: false,
      running: 1,
      waiting: 1,
      promisedMemoryMiB: 524,
      promisedPids: 128,
      limits: { jails: 1, defaults: { memoryMiB: 512 } },
      refused: { "queue-full": 1 },
    });
    expect((await call("status", ...at)).out).toMatch(
      /^serving: 1 running, 1 waiting; 524 of 524 MiB and 128 of 256 processes promised; refused since .*: queue-full 1$/,
    );
    expect((await call("maintenance", "on", ...at)).out).toMatch(/^maintenance, new sessions/);
    expect((await call("maintenance", "off", ...at)).out).toMatch(/^serving/);
    // The two have not finished when the time is up; then none is left.
    const began = Date.now();
    expect(await call("drain", "--wait-seconds", "1", ...at)).toMatchObject({
      code: 1,
      out: "ended 2 sessions that had not finished",
    });
    expect(Date.now() - began).toBeGreaterThanOrEqual(1000);
    expect(await call("drain", ...at)).toMatchObject({ code: 0, out: "no session is left" });
    expect(await status()).toMatchObject({ maintenance: true, sessions: 0 });
    // Asked for, the log keeps what the engine wrote.
    expect(await remote.stop()).toBe(0);
    expect(remote.log().filter((event) => event.event === "session")).toContainEqual(
      expect.objectContaining({
        code: 4512,
        reason: "draining; retry=30",
        stderr: "a reader said this",
      }),
    );
  }, 20_000);
});

describe("beside a site", () => {
  it("gives a ticket only to a browser that brought the key it printed", async () => {
    const { engines } = await toy();
    const site = await temporary("site");
    await writeFile(join(site, "index.html"), "<!doctype html><title>a site</title>");
    const remote = await running(
      { engines: [engines], jail: "unsafe-process", listen: "127.0.0.1:0" },
      site,
    );
    const { publicUrl } = remote.start;
    const at = (path: string) => new URL(path, publicUrl.replace("ws:", "http:")).href;
    const [, printed] = /^site (\S+)$/.exec(remote.out[0] as string) ?? [];
    expect(printed).toMatch(/\/remote\/enter\?key=[0-9a-f]{32}$/);
    const ticket = (headers: Record<string, string> = {}) => fetch(at("ticket"), { headers });
    // Reaching the port is not enough: every account of the machine can.
    expect((await fetch(at("/"))).status).toBe(200);
    expect((await ticket()).status).toBe(403);
    expect((await fetch(at("enter?key=0123456789abcdef0123456789abcdef"))).status).toBe(403);
    const entered = await fetch(printed as string, { redirect: "manual" });
    expect([entered.status, entered.headers.get("location")]).toEqual([303, "/"]);
    const [cookie, ...attributes] = (entered.headers.get("set-cookie") ?? "").split("; ");
    expect(attributes).toEqual(["Path=/remote/", "HttpOnly", "SameSite=Strict"]);
    const given = await ticket({ Cookie: cookie as string });
    expect(given.status).toBe(200);
    const secret = Buffer.from((remote.out[2] as string).slice("secret ".length), "hex");
    expect(
      await verifyRemoteTicket(secret, await given.text(), { audience: publicUrl }),
    ).toMatchObject({ ok: true });
    // Nor is the key enough behind a proxy, whose readers would all be this machine.
    expect(
      (await ticket({ Cookie: cookie as string, "X-Forwarded-For": "203.0.113.7" })).status,
    ).toBe(403);
    expect(await remote.stop()).toBe(0);
  }, 20_000);

  it("does not start over playgrounds whose headers it cannot read", async () => {
    const { engines } = await toy();
    const site = await temporary("site");
    await writeFile(join(site, "index.html"), "<!doctype html><title>a site</title>");
    await mkdir(join(site, "paidia"));
    await writeFile(join(site, "paidia", "index.json"), "{}");
    await writeFile(join(site, "paidia", "headers.json"), "{");
    const options = ["--jail", "unsafe-process", "--listen", "127.0.0.1:0"];
    expect(await call(engines, "--site", site, ...options)).toEqual({
      code: 1,
      out: "",
      err: expect.stringMatching(/paidia: headers\.json: .*JSON/),
    });
  });
});

describe("the program", () => {
  /** Starts `cli.ts` with a session whose reader's program runs, and holds a connection to this test. */
  async function program(...options: string[]) {
    const lifeline = createServer().listen(0, "127.0.0.1");
    await once(lifeline, "listening");
    const engine = once(lifeline, "connection") as Promise<[Socket]>;
    const engineGone = engine.then(([socket]) =>
      once(
        socket.on("error", () => {}),
        "close",
      ),
    );
    const { engines, build } = await toy((lifeline.address() as AddressInfo).port);
    const fixed = ["--jail", "unsafe-process", "--listen", "127.0.0.1:0"];
    const args = [engines, ...fixed, "--origin", "https://example.org", ...options];
    // The engines' folders are made in its own directory for them.
    const folders = await temporary("folders");
    const child = spawn(process.execPath, [join(import.meta.dirname, "cli.ts"), ...args], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, TMPDIR: folders },
    });
    onTestFinished(() => void child.kill("SIGKILL"));
    const exit = once(child, "exit") as Promise<[number | null, string | null]>;
    let said = "";
    child.stdout.on("data", (chunk) => (said += chunk));
    await expect.poll(() => said, { timeout: 10_000 }).toMatch(/^secret [0-9a-f]{64}$/m);
    const [, url, hex] = /^listening (\S+)\nsecret (\S+)$/m.exec(said) as RegExpExecArray;
    const connect = async () =>
      session(url as string, {
        build,
        worker: "exec",
        ticket: await signRemoteTicket(Buffer.from(hex as string, "hex"), {
          ttlSeconds: 60,
          audience: url as string,
        }),
      });
    const page = await connect();
    const textDocument = { uri: "playground:///t/main.txt", languageId: "toy" };
    for (const [method, params, id] of [
      ["initialize", {}, 1],
      ["textDocument/didOpen", { textDocument: { ...textDocument, version: 1, text: "" } }],
      ["playground/produce", { output: "run", trigger: "run", textDocument }, 2],
    ])
      page.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    await engine;
    /** Resolves once the remote lets its sessions finish: it then says so to whoever asks. */
    const stopping = () =>
      expect
        .poll(
          async () =>
            (await fetch(new URL("info", (url as string).replace("ws:", "http:")))).json(),
          { timeout: 5000 },
        )
        .toMatchObject({ maintenance: true });
    /** Resolves once the reader's program is gone, and the folder that its engine had. */
    const nothingLeft = async () => {
      await engineGone;
      await expect.poll(() => readdir(folders), { timeout: 5000 }).toEqual([]);
      lifeline.close();
    };
    return { child, exit, page, connect, stopping, nothingLeft };
  }

  it("asked to stop, ends the sessions that do not finish: nothing outlives it", async () => {
    const remote = await program("--stop-seconds", "1");
    // A page that left without a word more does not hold up the end.
    (remote.page as unknown as { _socket: Socket })._socket.pause();
    remote.page.close();
    remote.child.kill("SIGINT");
    const asked = Date.now();
    expect(await remote.exit).toEqual([0, null]);
    expect(Date.now() - asked).toBeLessThan(10_000);
    await remote.nothingLeft();
  }, 20_000);

  it("asked twice, ends them at once", async () => {
    const remote = await program("--stop-seconds", "60");
    remote.child.kill("SIGINT");
    await remote.stopping();
    remote.child.kill("SIGINT");
    expect(await remote.exit).toEqual([0, null]);
    await remote.nothingLeft();
  }, 20_000);

  it("ends what a session started when its page leaves, and goes on", async () => {
    const remote = await program();
    remote.page.close();
    await remote.nothingLeft();
    expect((await remote.connect()).readyState).toBe(WebSocket.OPEN);
    remote.child.kill("SIGINT");
    remote.child.kill("SIGINT");
    await remote.exit;
  }, 20_000);

  it("ends its sessions and their engines also when nobody reads its log any more", async () => {
    const remote = await program("--stop-seconds", "1", "--stop-on-stdin-close");
    // What a program that started it leaves when it is killed: no reader of the output, no writer of the input.
    remote.child.stdout.destroy();
    remote.child.stderr.destroy();
    remote.child.stdin.end();
    await remote.stopping();
    // A connection it turns away now is a line of the log, which fails to be written.
    await remote.connect();
    expect(await remote.exit).toEqual([0, null]);
    await remote.nothingLeft();
  }, 20_000);
});
