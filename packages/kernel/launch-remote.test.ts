import { afterEach, describe, expect, it, vi } from "vitest";
import { CLOSE_WORDS } from "../protocol/remote.ts";
import type { RemoteSettings } from "./config.ts";
import {
  QUEUE_MS,
  REMOTE_START_MS,
  RemoteRefusal,
  remoteLauncher,
  type SocketConstructor,
  TICKET_MS,
} from "./launch-remote.ts";

/** A WebSocket the test drives: what the page sent, and what the remote says. */
class FakeSocket {
  static all: FakeSocket[] = [];
  /** The subprotocol the "remote" picks. */
  static choose = "paidia-remote.2";
  readonly sent: string[] = [];
  readyState = 0;
  protocol = "";
  closed: { code?: number } | undefined;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly url: string;
  readonly offered: string[];
  constructor(url: string, offered: string[]) {
    this.url = url;
    this.offered = offered;
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number) {
    // What a browser's WebSocket does with a code a script may not send.
    if (code !== undefined && code !== 1000 && !(code >= 3000 && code <= 4999))
      throw new DOMException("invalid close code", "InvalidAccessError");
    this.readyState = 3;
    this.closed = { code: code ?? 1005 };
  }
  // The remote's side.
  open() {
    this.readyState = 1;
    this.protocol = FakeSocket.choose;
    this.onopen?.({});
  }
  say(frame: unknown) {
    this.onmessage?.({ data: typeof frame === "string" ? frame : JSON.stringify(frame) });
  }
  end(code: number, reason = "") {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const Socket = FakeSocket as unknown as SocketConstructor;
const remote = (over: Partial<RemoteSettings> = {}): RemoteSettings => ({
  name: "run",
  url: "wss://run.example.org/remote/",
  host: "run.example.org",
  ticket: undefined,
  limits: undefined,
  prefer: "local",
  roles: undefined,
  ...over,
});
const build = "a".repeat(64);
const welcome = (version = 2, limits: object = {}) => ({
  paidia: version,
  session: "s",
  resumed: false,
  received: 0,
  limits: {
    upBytes: 1000,
    downBytes: 4000,
    idleSeconds: 600,
    wallSeconds: 1800,
    resumeSeconds: 0,
    ...limits,
  },
  features: [],
});
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.unstubAllGlobals();
  FakeSocket.all = [];
  FakeSocket.choose = "paidia-remote.2";
  vi.useRealTimers();
});

describe("a worker on the remote", () => {
  it("offers .2 beside .1 and says hello with the package, its build and the worker", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    launcher.start("server", "ignored.js", true, {});
    const socket = FakeSocket.all[0] as FakeSocket;
    expect(socket.url).toBe("wss://run.example.org/remote/");
    expect(socket.offered).toEqual(["paidia-remote.2", "paidia-remote.1"]);
    socket.open();
    await tick();
    expect(JSON.parse(socket.sent[0] as string)).toEqual({
      paidia: 2,
      package: "toy",
      build,
      worker: "server",
    });
  });

  it("sends the site's ticket and the limits it lowers (wire .2), and asks for none on .1", async () => {
    const ticket = vi.fn(async () => "v1.claims.mac");
    const settings = remote({ ticket, limits: { memoryMiB: 64, wallSeconds: 10 } });
    const launcher = remoteLauncher(settings, { package: { id: "toy", build }, socket: Socket });
    launcher.start("server", "", false, {});
    // The socket waits for the ticket, not the remote.
    expect(FakeSocket.all).toEqual([]);
    await tick();
    (FakeSocket.all[0] as FakeSocket).open();
    expect(JSON.parse((FakeSocket.all[0] as FakeSocket).sent[0] as string)).toMatchObject({
      paidia: 2,
      ticket: "v1.claims.mac",
      limits: { memoryMiB: 64, wallSeconds: 10 },
    });
    // A remote that knows only .1: version 1, a hello without limits.
    FakeSocket.choose = "paidia-remote.1";
    launcher.start("server", "", false, {});
    await tick();
    (FakeSocket.all[1] as FakeSocket).open();
    const hello = JSON.parse((FakeSocket.all[1] as FakeSocket).sent[0] as string);
    expect(hello).toMatchObject({ paidia: 1, ticket: "v1.claims.mac" });
    expect(hello).not.toHaveProperty("limits");
    expect(ticket).toHaveBeenCalledTimes(2);
  });

  it("is ready at the welcome, tells the queue, then carries JSON-RPC both ways", async () => {
    const queued: number[] = [];
    const welcomed: unknown[] = [];
    const launcher = remoteLauncher(remote(), {
      package: { id: "toy", build },
      socket: Socket,
      onQueued: (n) => queued.push(n),
      onWelcome: (w) => welcomed.push(w),
    });
    const launched = launcher.start("server", "", false, {});
    const socket = FakeSocket.all[0] as FakeSocket;
    let ready = false;
    void launched.ready.then(() => {
      ready = true;
    });
    socket.open();
    await tick();
    socket.say({ paidia: 2, queued: 2 });
    socket.say({ paidia: 2, queued: 1 });
    await tick();
    expect(queued).toEqual([2, 1]);
    expect(ready).toBe(false);
    // The welcome is one, whatever every object has: only the remote's own `queued` counts.
    Object.assign(Object.prototype, { queued: 3 });
    try {
      socket.say(welcome(2, { memoryMiB: 64, cpuSeconds: 5 }));
    } finally {
      Reflect.deleteProperty(Object.prototype, "queued");
    }
    expect(queued).toEqual([2, 1]);
    await launched.ready;
    expect(welcomed).toHaveLength(1);
    const got: string[] = [];
    launched.channel.subscribe((m) => got.push(m));
    socket.say('{"jsonrpc":"2.0","id":1,"result":null}');
    launched.channel.send('{"jsonrpc":"2.0","id":2,"method":"x"}');
    expect(got).toEqual(['{"jsonrpc":"2.0","id":1,"result":null}']);
    expect(socket.sent.at(-1)).toBe('{"jsonrpc":"2.0","id":2,"method":"x"}');
  });

  it("refuses a frame before its welcome that is not the wire's, a binary frame, a version it did not offer", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    const expectRefused = async (setup: (socket: FakeSocket) => void, message: RegExp) => {
      const launched = launcher.start("server", "", false, {});
      const socket = FakeSocket.all.at(-1) as FakeSocket;
      socket.open();
      await tick();
      setup(socket);
      await expect(launched.ready).rejects.toThrow(message);
      expect(socket.closed).toEqual({ code: 4002 });
    };
    await expectRefused((s) => s.say('{"jsonrpc":"2.0","id":1}'), /spoke out of turn/);
    await expectRefused((s) => s.say("not json"), /spoke out of turn/);
    // The welcome of another version than the handshake's.
    await expectRefused((s) => s.say(welcome(1)), /spoke out of turn/);
    await expectRefused((s) => s.onmessage?.({ data: new ArrayBuffer(4) }), /binary frame/);
    FakeSocket.choose = "paidia-remote.9";
    const launched = launcher.start("server", "", false, {});
    (FakeSocket.all.at(-1) as FakeSocket).open();
    await expect(launched.ready).rejects.toThrow(/protocol this page did not offer/);
  });

  it("says why it was refused, from the close: maintenance with its retry time, a ticket, an origin, a build", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    const closeWith = async (code: number, reason: string) => {
      const launched = launcher.start("server", "", false, {});
      const socket = FakeSocket.all.at(-1) as FakeSocket;
      socket.open();
      await tick();
      socket.end(code, reason);
      return launched.ready.catch((e: unknown) => e) as Promise<RemoteRefusal>;
    };
    const maintenance = await closeWith(4503, "maintenance; retry=30");
    expect(maintenance).toBeInstanceOf(RemoteRefusal);
    expect(maintenance).toMatchObject({
      code: "remote-refused",
      closeCode: 4503,
      word: "maintenance",
      retrySeconds: 30,
    });
    expect(maintenance.message).toBe(
      "the remote run.example.org is in maintenance; try again in 30 s",
    );
    expect((await closeWith(4401, "ticket")).message).toMatch(/did not accept the site's ticket/);
    expect((await closeWith(4403, "origin")).message).toMatch(/does not list this page's origin/);
    expect(await closeWith(4404, "unknown-build")).toMatchObject({
      word: "unknown-build",
    });
    // A reason that is not a word of the list is never echoed.
    const odd = await closeWith(4503, "rm -rf; see /etc/passwd");
    expect(odd.word).toBeUndefined();
    expect(odd.message).not.toContain("passwd");
    // Each word has a sentence of its own: no reader or log meets the bare number.
    for (const [code, words] of Object.entries(CLOSE_WORDS))
      for (const word of words) {
        const { message } = await closeWith(Number(code), word);
        expect([word, message]).toEqual([word, expect.not.stringMatching(/closed the connection/)]);
      }
  });

  it("says at once that a remote was not reached, and what the page's policy lacks for it", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    const start = () => launcher.start("server", "", false, {}).ready.catch((e: unknown) => e);
    const failed = {
      code: "remote-failed",
      message: "could not connect to the remote run.example.org",
    };
    // A connection that never opened is a failure, not a refusal.
    const never = start();
    (FakeSocket.all.at(-1) as FakeSocket).end(1006, "");
    expect(await never).toMatchObject(failed);

    // The browser names the policy while the connection fails.
    const page = new EventTarget();
    vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
    vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
    const refuse = () => {
      const event = new Event("securitypolicyviolation");
      const said = { effectiveDirective: "connect-src", disposition: "enforce", blockedURI: "wss" };
      page.dispatchEvent(Object.assign(event, said));
    };
    const missing = {
      ...failed,
      message: `${failed.message}: this page's Content-Security-Policy refuses it: add wss://run.example.org to its connect-src`,
    };
    // Chromium: an `error` on a closed socket, and no `close` after it.
    const chromium = start();
    const socket = FakeSocket.all.at(-1) as FakeSocket;
    socket.readyState = 3;
    socket.onerror?.({});
    refuse();
    expect(await chromium).toMatchObject(missing);
    // Firefox and WebKit: the constructor throws.
    const Throws = class {
      constructor() {
        refuse();
        throw new DOMException("The operation is insecure.", "SecurityError");
      }
    } as unknown as SocketConstructor;
    const refused = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Throws });
    const { ready } = refused.start("server", "", false, {});
    await expect(ready).rejects.toMatchObject(missing);
  });

  it("reports a remote that ends a worker that runs, with the limit that did it", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    const launched = launcher.start("server", "", false, {});
    const socket = FakeSocket.all[0] as FakeSocket;
    socket.open();
    await tick();
    socket.say(welcome());
    await launched.ready;
    const failures: string[] = [];
    launched.onFailed((m) => failures.push(m));
    socket.end(4507, "memory");
    expect(failures).toEqual(["the remote run.example.org ended the session: its memory limit"]);
  });

  it("stop() closes the socket and reports nothing; so does close() for every worker", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    const a = launcher.start("server", "", false, {});
    const b = launcher.start("other", "", false, {});
    const [one, two] = FakeSocket.all as [FakeSocket, FakeSocket];
    for (const s of [one, two]) {
      s.open();
      await tick();
      s.say(welcome());
    }
    await Promise.all([a.ready, b.ready]);
    const failures: string[] = [];
    a.onFailed((m) => failures.push(m));
    b.onFailed((m) => failures.push(m));
    a.stop();
    expect(one.closed).toEqual({ code: 1000 });
    launcher.close();
    expect(two.closed).toEqual({ code: 1000 });
    one.end(1000);
    two.end(1000);
    expect(failures).toEqual([]);
  });

  it("gives up on a worker that does not start in time, with the manifest's budget", async () => {
    vi.useFakeTimers();
    const launcher = remoteLauncher(remote(), {
      package: { id: "toy", build },
      socket: Socket,
      startMs: (worker) => (worker === "slow" ? 5000 : undefined),
    });
    const launched = launcher.start("slow", "", false, {});
    const caught = launched.ready.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(4999);
    expect((FakeSocket.all[0] as FakeSocket).closed).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    expect(await caught).toMatchObject({ code: "remote-failed" });
    expect((FakeSocket.all[0] as FakeSocket).closed).toEqual({ code: 1000 });
  });

  it("fails the worker when the site's ticket endpoint fails, and sends no hello", async () => {
    const launcher = remoteLauncher(
      remote({
        ticket: async () => {
          throw new Error("HTTP 500");
        },
      }),
      { package: { id: "toy", build }, socket: Socket },
    );
    const launched = launcher.start("server", "", false, {});
    await expect(launched.ready).rejects.toMatchObject({
      code: "remote-refused",
      message: "the site's ticket endpoint failed: HTTP 500",
    });
    expect(FakeSocket.all).toEqual([]);
  });

  it("waits for the ticket, the queue and the start, each with its own limit", async () => {
    vi.useFakeTimers();
    let answer = (_: string) => {};
    const ticket = () => new Promise<string>((resolve) => (answer = resolve));
    const launcher = remoteLauncher(remote({ ticket }), {
      package: { id: "toy", build },
      socket: Socket,
    });
    const start = () => {
      const launched = launcher.start("server", "", false, {});
      return { launched, failed: launched.ready.catch((e: Error) => e.message) };
    };
    // A ticket that takes longer than a remote waits for its hello is no late hello.
    const { launched } = start();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(FakeSocket.all).toEqual([]);
    answer("v1.claims.mac");
    await vi.advanceTimersByTimeAsync(0);
    const socket = FakeSocket.all[0] as FakeSocket;
    socket.open();
    expect(JSON.parse(socket.sent[0] as string)).toMatchObject({ ticket: "v1.claims.mac" });
    // The queue is the remote's to end: longer than a start may take, and the start is then in time.
    socket.say({ paidia: 2, queued: 1 });
    await vi.advanceTimersByTimeAsync(REMOTE_START_MS + 15_000);
    socket.say(welcome());
    await launched.ready;

    // One that is told of a place and then nothing more.
    const forgotten = start();
    answer("v1.claims.mac");
    await vi.advanceTimersByTimeAsync(0);
    (FakeSocket.all[1] as FakeSocket).open();
    (FakeSocket.all[1] as FakeSocket).say({ paidia: 2, queued: 1 });
    await vi.advanceTimersByTimeAsync(QUEUE_MS);
    expect(await forgotten.failed).toMatch(/left the page in its queue/);

    // No ticket, or something else: the site's endpoint is named, not the remote.
    const none = start();
    await vi.advanceTimersByTimeAsync(TICKET_MS);
    expect(await none.failed).toBe("the site's ticket endpoint did not answer within 30 s");
    const page = start();
    answer("<!doctype html>");
    expect(await page.failed).toMatch(
      /^the site's ticket endpoint gave something that is no ticket/,
    );
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("asks a path of the site for a fresh ticket, and names it with what was wrong", async () => {
    const answers = [
      new Response("v1.claims.mac\n"),
      new Response("no such reader", { status: 403 }),
      // A login page in the ticket's place, and a server that writes a text as JSON.
      new Response("<!doctype html>"),
      Response.json("v1.claims.mac"),
    ];
    const asked = vi.fn(async (..._: Parameters<typeof fetch>) => answers.shift() as Response);
    vi.stubGlobal("fetch", asked);
    const launcher = remoteLauncher(remote({ ticket: "https://site.example/ticket" }), {
      package: { id: "toy", build },
      socket: Socket,
    });
    const start = () => launcher.start("server", "", false, {}).ready.catch((e: Error) => e);
    void start();
    await vi.waitFor(() => expect(FakeSocket.all).toHaveLength(1));
    const [socket] = FakeSocket.all as [FakeSocket];
    socket.open();
    expect(JSON.parse(socket.sent[0] as string)).toMatchObject({ ticket: "v1.claims.mac" });
    for (const message of [
      "the site's ticket endpoint failed: /ticket: HTTP 403",
      ...Array(2).fill(expect.stringMatching(/gave something that is no ticket/)),
    ])
      expect(await start()).toMatchObject({ code: "remote-refused", message });
    expect(FakeSocket.all).toHaveLength(1);
    expect(asked.mock.calls.map(([url, init]) => [String(url), init])).toEqual(
      Array(4).fill([
        "https://site.example/ticket",
        // The browser holds the request to this origin (`tests/remote.spec.ts`).
        { mode: "same-origin", cache: "no-store" },
      ]),
    );
  });

  it("ends a worker whose message is over what the remote takes (4002), before sending it", async () => {
    const launcher = remoteLauncher(remote(), { package: { id: "toy", build }, socket: Socket });
    const launched = launcher.start("server", "", false, {});
    const socket = FakeSocket.all[0] as FakeSocket;
    socket.open();
    await tick();
    socket.say(welcome());
    await launched.ready;
    const failures: string[] = [];
    launched.onFailed((m) => failures.push(m));
    launched.channel.send("x".repeat(1001));
    expect(socket.sent).toHaveLength(1);
    expect(socket.closed).toEqual({ code: 4002 });
    expect(failures[0]).toMatch(/over its limit of 1000 bytes/);
  });
});
