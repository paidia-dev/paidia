// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The VM test's client (checks.remote-vm): what a page does over the wire, as
 * a command. Every result is one JSON object per line on stdout, which the
 * test script reads.
 *
 *   client.ts smoke   <url> <package> <build> <worker> [flags]
 *       hello, welcome, an `initialize` request answered
 *   client.ts origin  <url> <package> <build> <worker> --origin <o>
 *       a page of another origin: the close it gets
 *   client.ts probes  <url> <package> <build> --host … --port … --outside …
 *                     --pid … --abstract … --closure-size … --secrets a,b [--only a,b]
 *       each probe of the hostile worker, one session each
 *   client.ts ends    <url> <package> <build> <probe> [flags]
 *       a probe that ends the session: the close; `--limits <json>` are the page's limits
 *   client.ts sessions <url> <package> <build> --token <word>
 *       session a plants a file in its jail, takes all the epoll watches it can get and stays; b, a
 *       second session, looks for the file
 *   client.ts document <url> <package> <build> --worker <id>
 *       opens a document of the page's and asks the hostile language server behind `worker lsp` for its
 *       text and for places outside it: the answer as the page gets it
 *   client.ts limits  <url> <package> <build> <worker> --limits <json>
 *       hello with the page's limits (wire .2): the welcome's limits, or the close
 *   client.ts queue   <url> <package> <build> --jails <n>
 *       n sessions hold their jails; one more is told its place, then admitted
 *       when one leaves
 *
 * `probes` and `ends` take `--native` (with `--worker exec`): the probe is the code of a native
 * engine, run as a program by `worker exec` in the same jail (D99); its result is the
 * program's last line of output.
 *
 * `--tasks <n>` is the `tasks` probe's count: the jail's tasks it makes threads up to.
 *
 * flags: --ticket-secret-file <file> (ticket secret, hex), --audience <url>, --origin <o>
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import WebSocket from "ws";
import { REMOTE_SUBPROTOCOLS, remoteVersion, signRemoteTicket } from "../../protocol/index.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    "ticket-secret-file": { type: "string" },
    audience: { type: "string" },
    origin: { type: "string" },
    host: { type: "string" },
    port: { type: "string" },
    outside: { type: "string" },
    pid: { type: "string" },
    abstract: { type: "string" },
    "closure-size": { type: "string" },
    secrets: { type: "string" },
    only: { type: "string" },
    token: { type: "string" },
    jails: { type: "string" },
    seconds: { type: "string" },
    worker: { type: "string" },
    limits: { type: "string" },
    native: { type: "boolean" },
    tasks: { type: "string" },
  },
});
const [command, url = "", pkg = "", build = ""] = positionals;
const out = (value: unknown) => console.log(JSON.stringify(value));

// A command that waits for something that can no longer happen ends with an error, not
// with Node's silent exit 13 (an unsettled top-level await), and never runs forever.
process.on("beforeExit", () => {
  console.error(`${positionals[0]}: nothing left to wait for, but the command did not finish`);
  process.exit(1);
});
setTimeout(() => {
  console.error(`${positionals[0]}: no result in ten minutes`);
  process.exit(1);
}, 600_000).unref();

async function ticket(): Promise<string | undefined> {
  if (!values["ticket-secret-file"]) return undefined;
  const secret = new Uint8Array(
    Buffer.from(readFileSync(values["ticket-secret-file"], "utf8").trim(), "hex"),
  );
  return signRemoteTicket(secret, { ttlSeconds: 60, audience: values.audience ?? url });
}

type Close = { code: number; reason: string };
interface Frame {
  id?: number;
  session?: string;
  queued?: number;
  limits?: Record<string, number>;
  result?: { escaped?: boolean; detail?: string; raw?: string; status?: string };
}

/** A frame; a close here is a test that failed. */
const frameOf = (x: Frame | Close): Frame => {
  if ("code" in x) throw new Error(`the session closed: ${x.code} ${x.reason}`);
  return x;
};

/** One connection: hello, then requests. */
class Session {
  readonly ws: WebSocket;
  readonly closed: Promise<Close>;
  readonly frames: string[] = [];
  #waiters: (() => void)[] = [];
  #id = 0;

  constructor(origin?: string) {
    this.ws = new WebSocket(url, [...REMOTE_SUBPROTOCOLS], origin ? { origin } : {});
    this.closed = new Promise((resolve) => {
      this.ws.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
      this.ws.on("error", () => resolve({ code: -1, reason: "handshake failed" }));
    });
    this.ws.on("message", (data) => {
      this.frames.push(data.toString());
      for (const w of this.#waiters.splice(0)) w();
    });
    void this.closed.then(() => {
      for (const w of this.#waiters.splice(0)) w();
    });
  }

  async hello(worker: string, ticket?: string, limits?: object): Promise<void> {
    // The connection may be open already: the caller's `await ticket()` ran meanwhile, and
    // an "open" that came then is gone (the hello never went out, the server closed with
    // `late-hello`, and the command ended with Node's exit 13). One that closes before it
    // opens ends the hello; `welcome()` then reports the close.
    if (this.ws.readyState === WebSocket.CONNECTING) {
      const opened = await Promise.race([
        new Promise<true>((resolve, reject) => {
          this.ws.once("open", () => resolve(true));
          this.ws.once("error", reject);
        }),
        this.closed.then(() => false as const),
      ]);
      if (!opened) return;
    } else if (this.ws.readyState !== WebSocket.OPEN) return;
    // The version the handshake settled (the remote picks the newest it knows).
    const version = remoteVersion(this.ws.protocol) ?? 1;
    this.ws.send(
      JSON.stringify({
        paidia: version,
        package: pkg,
        build,
        worker,
        ...(ticket ? { ticket } : {}),
        ...(limits ? { limits } : {}),
      }),
    );
  }

  /** The next frame satisfying `want`, or the close that comes first. */
  async next(want: (frame: Frame) => boolean, ms = 60_000): Promise<Frame | Close> {
    const deadline = Date.now() + ms;
    let seen = 0;
    for (;;) {
      while (seen < this.frames.length) {
        const frame = JSON.parse(this.frames[seen++] as string);
        if (want(frame)) return frame;
      }
      const state = await Promise.race([
        new Promise<"frame">((resolve) => this.#waiters.push(() => resolve("frame"))),
        this.closed.then((close) => close),
        new Promise<"late">((resolve) =>
          setTimeout(() => resolve("late"), Math.max(0, deadline - Date.now())),
        ),
      ]);
      if (state === "late") throw new Error("no frame in time");
      if (typeof state === "object") {
        // Frames that came with the close still count.
        while (seen < this.frames.length) {
          const frame = JSON.parse(this.frames[seen++] as string);
          if (want(frame)) return frame;
        }
        return state;
      }
    }
  }

  welcome = () => this.next((f) => f.session !== undefined);

  /** A request, and its response (or the close). */
  async request(method: string, params: object, ms?: number): Promise<Frame | Close> {
    const id = ++this.#id;
    this.ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    return this.next((f) => f.id === id, ms);
  }

  notify(method: string, params: object) {
    this.ws.send(JSON.stringify({ jsonrpc: "2.0", method, params }));
  }

  close() {
    this.ws.close(1000);
  }
}

const isClose = (x: unknown): x is Close =>
  typeof x === "object" && x !== null && "code" in x && "reason" in x && !("session" in x);

/** Opens a session on a worker, after its welcome. */
async function open(
  worker: string,
  origin?: string,
  limits?: object,
): Promise<{ session: Session; refused?: Close }> {
  const session = new Session(origin ?? values.origin);
  await session.hello(worker, await ticket(), limits);
  const welcome = await session.welcome();
  return isClose(welcome) ? { session, refused: welcome } : { session };
}

/**
 * One probe on an open session: the hostile worker's own method, or with `--native` the
 * probe as the document of a native engine's `worker exec`, whose output is the result.
 */
async function probe(
  session: Session,
  name: string,
  extra: object,
  ms: number,
): Promise<Frame | Close> {
  if (!values.native) return session.request("probe", { name, ...extra }, ms);
  const uri = "playground:///native/probe.json";
  const started = await session.request("initialize", {
    processId: null,
    rootUri: null,
    capabilities: {},
  });
  if (isClose(started)) return started;
  session.notify("textDocument/didOpen", {
    textDocument: { uri, languageId: "json", version: 1, text: JSON.stringify({ name, ...extra }) },
  });
  const answer = await session.request(
    "playground/produce",
    { output: "run", trigger: "run", textDocument: { uri } },
    ms,
  );
  if (isClose(answer)) return answer;
  // The program's output: the text items of its stdout, in order.
  let text = "";
  for (const frame of session.frames) {
    const message = JSON.parse(frame) as {
      method?: string;
      params?: { items?: { data?: { stream?: string; text?: string } }[] };
    };
    if (message.method === "playground/items")
      for (const item of message.params?.items ?? [])
        if (item.data?.stream === "stdout") text += item.data.text ?? "";
  }
  const line = text.trim().split("\n").at(-1) ?? "";
  try {
    return { result: JSON.parse(line) };
  } catch {
    // Not a result: the program was stopped or printed something else.
    return {
      result: {
        escaped: false,
        detail: `no result: ${text.length} bytes of output`,
        raw: text.slice(-200),
      },
    };
  }
}

const params = () => ({
  host: values.host,
  port: Number(values.port),
  outside: values.outside,
  pid: Number(values.pid),
  abstract: values.abstract,
  closureSize: Number(values["closure-size"]),
  secrets: (values.secrets ?? "").split(",").filter(Boolean),
  tasks: Number(values.tasks),
});

switch (command) {
  case "smoke": {
    const { session, refused } = await open(positionals[4] ?? "server");
    if (refused) {
      out({ ok: false, closed: refused });
      process.exit(1);
    }
    const answer = await session.request("initialize", {
      processId: null,
      rootUri: null,
      capabilities: {},
    });
    session.close();
    out({ ok: !isClose(answer) && answer.result !== undefined, answer });
    process.exit(isClose(answer) || answer.result === undefined ? 1 : 0);
    break;
  }
  case "limits": {
    const session = new Session(values.origin);
    await session.hello(
      positionals[4] ?? "server",
      await ticket(),
      JSON.parse(values.limits ?? "{}") as object,
    );
    const welcome = await session.welcome();
    if (isClose(welcome)) out({ closed: welcome });
    else out({ limits: welcome.limits });
    session.close();
    break;
  }
  case "origin": {
    const session = new Session(values.origin);
    await session.hello(positionals[4] ?? "server", await ticket());
    out({ closed: await session.closed });
    break;
  }
  case "probes": {
    const names = values.only
      ? values.only.split(",")
      : [
          "identity",
          "environment",
          "file-descriptors",
          "host-name",
          "network-interfaces",
          "connect-outside",
          "connect-supervisor",
          "dns",
          "abstract-socket",
          "unix-sockets",
          "read-host-files",
          "store-listing",
          "process-list",
          "write-outside",
          "cgroup-files",
          "symlink",
          "syscalls",
          "disk",
          "large-file",
          "landlock",
        ];
    for (const name of names) {
      const { session, refused } = await open(values.worker ?? "attack");
      if (refused) {
        out({ probe: name, closed: refused });
        continue;
      }
      const answer = await probe(session, name, params(), 90_000);
      out(isClose(answer) ? { probe: name, closed: answer } : { probe: name, ...answer.result });
      session.close();
      await session.closed;
    }
    break;
  }
  case "ends": {
    const name = positionals[4] ?? "";
    const limits = values.limits ? (JSON.parse(values.limits) as object) : undefined;
    const { session, refused } = await open(values.worker ?? "attack", undefined, limits);
    if (refused) {
      out({ probe: name, closed: refused });
      break;
    }
    const answer = await probe(session, name, params(), 120_000);
    out({ probe: name, closed: isClose(answer) ? answer : await closeAfter(session, answer) });
    break;
  }
  case "sessions": {
    const token = values.token ?? "token";
    const a = await open(values.worker ?? "attack");
    const planted = frameOf(await a.session.request("probe", { name: "plant", token }));
    const took = frameOf(await a.session.request("probe", { name: "watches" }));
    const b = await open(values.worker ?? "attack");
    const found = frameOf(await b.session.request("probe", { name: "find", token }));
    out({ planted: planted.result, took: took.result, found: found.result });
    a.session.close();
    b.session.close();
    break;
  }
  case "document": {
    const { session } = await open(values.worker ?? "attack");
    const uri = "playground:///attack/main.attack";
    session.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "attack", version: 1, text: "the reader's text" },
    });
    out(frameOf(await session.request("probe", { name: "document", uri })).result);
    session.close();
    break;
  }
  case "queue": {
    const n = Number(values.jails);
    const holders = [];
    for (let i = 0; i < n; i++) {
      const held = await open(values.worker ?? "attack");
      await held.session.request("probe", { name: "hold" });
      holders.push(held.session);
    }
    const extra = new Session(values.origin);
    await extra.hello(values.worker ?? "attack", await ticket());
    const queued = await extra.next(
      (f) => f.queued !== undefined || f.session !== undefined,
      10_000,
    );
    holders[0]?.close();
    const admitted = await extra.welcome();
    out({
      queuedPlace: isClose(queued) ? null : (queued.queued ?? null),
      admitted: !isClose(admitted),
    });
    extra.close();
    for (const h of holders) h.close();
    break;
  }
  case "hold": {
    // n sessions that keep their jails for `--seconds`, for a test that kills the supervisor.
    const held = [];
    for (let i = 0; i < Number(values.jails); i++) {
      const { session } = await open(values.worker ?? "attack");
      await session.request("probe", { name: "hold" });
      held.push(session);
    }
    out({ holding: held.length });
    await new Promise((resolve) => setTimeout(resolve, Number(values.seconds) * 1000));
    break;
  }
  case "outlive": {
    // Starts processes meant to outlive the session, then leaves it.
    const { session } = await open(values.worker ?? "attack");
    const answer = frameOf(
      await session.request("probe", { name: "outlive", marker: values.token }),
    );
    session.close();
    out({ started: answer.result, closed: await session.closed });
    break;
  }
  default:
    console.error(`unknown command ${command}`);
    process.exit(2);
}
process.exit(0);

/** A probe that answered when it should have ended the session: wait for the close. */
async function closeAfter(session: Session, answer: unknown): Promise<unknown> {
  return Promise.race([
    session.closed,
    new Promise((resolve) => setTimeout(() => resolve({ answered: answer }), 30_000)),
  ]);
}
