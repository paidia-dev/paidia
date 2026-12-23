import { afterEach, describe, expect, it, vi } from "vitest";
import type { RemoteSettings } from "./config.ts";
import { RemoteRefusal, remoteLauncher, type SocketConstructor } from "./launch-remote.ts";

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
    (FakeSocket.all[0] as FakeSocket).open();
    await tick();
    expect(JSON.parse((FakeSocket.all[0] as FakeSocket).sent[0] as string)).toMatchObject({
      paidia: 2,
      ticket: "v1.claims.mac",
      limits: { memoryMiB: 64, wallSeconds: 10 },
    });
    // A remote that knows only .1: version 1, a hello without limits.
    FakeSocket.choose = "paidia-remote.1";
    launcher.start("server", "", false, {});
    (FakeSocket.all[1] as FakeSocket).open();
    await tick();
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
      temporary: true,
    });
    expect(maintenance.message).toBe(
      "the remote run.example.org is in maintenance; try again in 30 s",
    );
    expect((await closeWith(4401, "ticket")).message).toMatch(/did not accept the site's ticket/);
    expect((await closeWith(4403, "origin")).message).toMatch(/does not list this page's origin/);
    expect(await closeWith(4404, "unknown-build")).toMatchObject({
      word: "unknown-build",
      temporary: false,
    });
    // A reason that is not a word of the list is never echoed.
    const odd = await closeWith(4503, "rm -rf; see /etc/passwd");
    expect(odd.word).toBeUndefined();
    expect(odd.message).not.toContain("passwd");
    // A connection that never opened is a failure, not a refusal.
    const never = launcher.start("server", "", false, {});
    (FakeSocket.all.at(-1) as FakeSocket).end(1006, "");
    expect(await never.ready.catch((e: unknown) => e)).toMatchObject({ code: "remote-failed" });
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
    const caught = launched.ready.catch((e: unknown) => e);
    (FakeSocket.all[0] as FakeSocket).open();
    expect(await caught).toMatchObject({
      code: "remote-refused",
      message: expect.stringContaining("HTTP 500"),
    });
    expect((FakeSocket.all[0] as FakeSocket).sent).toEqual([]);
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
