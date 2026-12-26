/**
 * Starts the remote's program over an engines directory, for `paidia check --engines`,
 * `exercises` and `pages`, and for the tests. The remote is AGPL-3.0-or-later while the rest is MIT
 * OR Apache-2.0, so nothing here imports it: it runs as a program of its own, which prints where it
 * listens and the secret its tickets are signed with (docs/remote.md, "Try it on your machine").
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { signRemoteTicket } from "../protocol/remote.ts";
import { type Ended, LOGS, type RemoteOptions } from "./remote-host.ts";

/** A remote started on loopback over an engines directory, and how to stop it. */
export interface StartedEngines {
  /** The remote as the options name one: its URL, a ticket for each connection, the directory. */
  remote: RemoteOptions;
  close(): Promise<void>;
}

/**
 * The remote's program: this repository's, else the one of `@paidia/remote` installed beside this
 * package, else `paidia-remote` on the path. Only its place is asked for: nothing of it is loaded.
 */
function program(): [string, ...string[]] {
  const own = fileURLToPath(new URL("../remote/cli.ts", import.meta.url));
  if (existsSync(own)) return [process.execPath, own];
  try {
    const installed = fileURLToPath(new URL("./cli.js", import.meta.resolve("@paidia/remote")));
    if (existsSync(installed)) return [process.execPath, installed];
  } catch {
    // Not installed here.
  }
  return ["paidia-remote"];
}

/** How long the log may take to say why a worker was ended: until its processes are. */
const LOG_MS = 3000;
/** How many of a worker's last lines on stderr a failure quotes. */
const LAST_LINES = 30;

/** A control character but the line's end and the tab, and the rest of a sequence that it may begin. */
const CONTROLS = /(?![\n\t])\p{Cc}(?:\[?[\d;:<=>?]*[ -/]*[@-~])?/gu;
/** An escape sequence of a terminal: from ESC and a bracket, or from the one character for both. */
const isSequence = (found: string): boolean => found.startsWith("\u001b[") || found[0] === "\u009b";

/** What a worker wrote, for a message: it moves no cursor, and none of its lines passes for one of the report. */
const quoted = (text: string): string =>
  text
    .trimEnd()
    .replace(CONTROLS, (found) => (isSequence(found) ? "" : found.slice(1)))
    .split("\n")
    .slice(-LAST_LINES)
    .join("\n    ");

/** What the remote's log says of each worker that it ended by itself, from its lines (`packages/remote/log.ts`). */
function readLog() {
  interface Line extends Ended {
    event: string;
    error?: string;
    stderr?: string;
  }
  const ends: Line[] = [];
  const waiting = new Set<() => void>();
  let rest = "";
  const add = (text: string) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      let said: Partial<Line>;
      try {
        said = JSON.parse(line);
      } catch {
        continue;
      }
      // A client's own close (1000) is no failure, and nobody asks about it.
      if ((said.event !== "session" && said.event !== "refused") || said.code === 1000) continue;
      ends.push(said as Line);
      if (ends.length > 100) ends.shift();
    }
    for (const look of [...waiting]) look();
  };
  /** The first line of such an end that no other worker has taken. */
  const take = (ended: Ended): Line | undefined => {
    const at = ends.findIndex(
      (line) =>
        line.package === ended.package &&
        line.build === ended.build &&
        line.worker === ended.worker &&
        line.code === ended.code,
    );
    return at < 0 ? undefined : ends.splice(at, 1)[0];
  };
  const why = (ended: Ended): Promise<string | undefined> =>
    new Promise((resolve) => {
      const done = (line: Line | undefined) => {
        clearTimeout(timer);
        waiting.delete(look);
        const said = [line?.error, line?.stderr].map((text) => quoted(text ?? ""));
        resolve(said.filter(Boolean).join("\n    ") || undefined);
      };
      const look = () => {
        const line = take(ended);
        if (line) done(line);
      };
      const timer = setTimeout(() => done(undefined), LOG_MS);
      waiting.add(look);
      look();
    });
  return { add, why };
}

/**
 * Starts a remote on a loopback port over `engines` (`paidia engines`), with the jail that holds
 * nothing (`unsafe-process`) and a ticket secret of its own (D71): what `paidia check --engines`
 * runs on. Its log keeps what a worker writes to stderr, and a failure says it: the package is the caller's
 * own. It takes only a client that sends no `Origin`, as Node's. The remote stops when its
 * stdin closes, so it ends with this process however this one ends, also when it is killed.
 */
export async function startEngines(engines: string): Promise<StartedEngines> {
  const [command, ...args] = program();
  const child = spawn(
    command,
    [
      ...args,
      engines,
      "--jail",
      "unsafe-process",
      "--listen",
      "127.0.0.1:0",
      "--stop-on-stdin-close",
      "--log-stderr",
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  // The pipe is written to by nobody: a child that is gone already must not fail this process.
  child.stdin.on("error", () => {});
  const ended = new Promise<void>((resolve) => {
    child.once("error", () => resolve());
    child.once("close", () => resolve());
  });
  const log = readLog();
  const [url, secret] = await new Promise<[string, Buffer]>((resolve, reject) => {
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      out += text;
      const found = /^listening (\S+)\nsecret ([0-9a-f]+)$/m.exec(out);
      if (found) resolve([found[1] as string, Buffer.from(found[2] as string, "hex")]);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      // Its reason, if it does not start; then its log.
      if (err.length < 10_000) err += text;
      log.add(text);
    });
    child.once("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error(
              "an engines directory needs the remote's program, paidia-remote: install @paidia/remote beside this package, or put its paidia-remote on the path (it is AGPL-3.0-or-later, so @paidia/core does not include it); or name a remote that runs (--remote, or startPackage's remote)",
            )
          : error,
      ),
    );
    child.once("close", (code) =>
      reject(new Error(`${engines}: the remote did not start (exit ${code}):\n${err.trim()}`)),
    );
  });
  LOGS.set(url, log.why);
  return {
    remote: {
      url,
      ticket: () => signRemoteTicket(new Uint8Array(secret), { ttlSeconds: 60, audience: url }),
      engines,
    },
    async close() {
      LOGS.delete(url);
      child.stdin.end();
      await ended;
    },
  };
}
