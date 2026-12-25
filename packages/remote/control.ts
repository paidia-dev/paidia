// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The control socket (docs/plan.md D93): a Unix socket in the service's runtime
 * directory, mode 0600, so that only the service's own user (and root) reaches
 * it. Both ends are here: `listenControl` in the remote, `ask` in `paidia-remote
 * status | maintenance | drain` (./commands.ts), which are one program of one version.
 *
 * One request is one line of JSON, the answer is one line, and the connection closes:
 * `{"command":"status"}`; `{"command":"maintenance","on":true}`, which refuses new sessions with
 * 4503 `maintenance` while those that run finish, or takes them again; `{"command":"end"}`, which
 * ends the sessions that are left with 4512. The answer is `{"ok":true,"status":…}`
 * (`RemoteStatus`), after the command, or `{"ok":false,"error":"…"}`.
 *
 * It is also the sign that a remote runs: a start takes it before it touches the cgroup, where it
 * would end the jails of another (./listen.ts, D239). Until the start is done it answers so.
 */
import { chmod, lstat, unlink } from "node:fs/promises";
import { createConnection, createServer, type Server } from "node:net";
import type { Remote, RemoteStatus } from "./server.ts";

/** What the socket is asked. */
export type ControlRequest =
  | { command: "status" }
  | { command: "maintenance"; on: boolean }
  | { command: "end" };

/** What the socket answers. */
export type ControlAnswer = { ok: true; status: RemoteStatus } | { ok: false; error: string };

/** A request longer than this is not one of ours. */
const MAX_REQUEST = 1024;
/** How long a connection has to send its request. */
const REQUEST_MS = 5000;

/** Answers one request against a remote: the socket's logic, without the socket. */
export async function control(remote: Remote, line: string): Promise<ControlAnswer> {
  let request: { command?: unknown; on?: unknown } | null;
  try {
    request = JSON.parse(line) as typeof request;
  } catch {
    return { ok: false, error: "a request is one line of JSON" };
  }
  if (request?.command === "maintenance" && typeof request.on === "boolean")
    remote.setMaintenance(request.on);
  else if (request?.command === "end") await remote.drain({ waitSeconds: 0 });
  else if (request?.command !== "status")
    return { ok: false, error: "command is status, maintenance (with on) or end" };
  return { ok: true, status: remote.status() };
}

export interface Control {
  /** The socket's path. */
  path: string;
  close(): Promise<void>;
}

const STARTING: ControlAnswer = {
  ok: false,
  error: "the remote is still starting: ask again once it listens",
};

/** Whether something listens on a Unix socket. */
const answers = (path: string): Promise<boolean> =>
  new Promise((resolve, reject) => {
    const connection = createConnection(path);
    connection.on("connect", () => {
      connection.destroy();
      resolve(true);
    });
    connection.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ECONNREFUSED" || error.code === "ENOENT") resolve(false);
      else reject(new Error(`${path}: ${error.message}`));
    });
  });

/**
 * Listens on `path`. The socket file of a predecessor that has ended is removed first; one where
 * another remote still answers is not, nor a file that is no socket: the call fails. The file is
 * made with mode 0600. `remote` gives the remote, or undefined while it starts. A connection that
 * sends no request within `requestMs` is cut; the answer has its time, for `end` waits until the
 * last jail is gone.
 */
export async function listenControl(
  path: string,
  remote: () => Remote | undefined,
  requestMs = REQUEST_MS,
): Promise<Control> {
  const existing = await lstat(path).catch(() => undefined);
  if (existing) {
    if (!existing.isSocket()) throw new Error(`${path} exists and is not a socket`);
    if (await answers(path))
      throw new Error(
        `${path}: another remote answers there; to run a second one, give it a control socket, a cgroup and an address of its own`,
      );
    await unlink(path);
  }
  const server: Server = createServer((connection) => {
    let buffered = "";
    connection.setEncoding("utf8");
    connection.setTimeout(requestMs, () => connection.destroy());
    connection.on("error", () => {});
    connection.on("data", (chunk: string) => {
      buffered += chunk;
      const end = buffered.indexOf("\n");
      if (end < 0 && buffered.length <= MAX_REQUEST) return;
      connection.setTimeout(0);
      const line = end < 0 ? "" : buffered.slice(0, end);
      buffered = "";
      const running = remote();
      const answer: Promise<ControlAnswer> =
        end < 0
          ? Promise.resolve({ ok: false, error: "a request is one line" })
          : running === undefined
            ? Promise.resolve(STARTING)
            : control(running, line);
      void answer.then((said) => connection.end(`${JSON.stringify(said)}\n`));
    });
  });
  // A socket is made with the process's umask: closed to everyone but its owner from the start.
  const umask = process.umask(0o177);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(path, resolve);
    });
  } finally {
    process.umask(umask);
  }
  await chmod(path, 0o600);
  return {
    path,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await unlink(path).catch(() => {});
    },
  };
}

/** Sends one request; what the remote does after it, or an error that says what the socket said. */
export function ask(
  socket: string,
  request: ControlRequest,
  timeoutMs = 5000,
): Promise<RemoteStatus> {
  return new Promise((resolve, reject) => {
    const connection = createConnection(socket);
    let received = "";
    connection.setEncoding("utf8");
    connection.setTimeout(timeoutMs, () => {
      connection.destroy();
      reject(new Error(`${socket}: no answer within ${timeoutMs / 1000} s`));
    });
    connection.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        new Error(
          error.code === "ENOENT" || error.code === "ECONNREFUSED"
            ? `${socket}: no remote listens there`
            : error.code === "EACCES"
              ? `${socket}: not allowed: the socket is for the service's own user and root (run0 paidia-remote …)`
              : `${socket}: ${error.message}`,
        ),
      ),
    );
    connection.on("connect", () => connection.write(`${JSON.stringify(request)}\n`));
    connection.on("data", (chunk: string) => {
      received += chunk;
    });
    connection.on("end", () => {
      let answer: ControlAnswer;
      try {
        answer = JSON.parse(received) as ControlAnswer;
      } catch {
        return reject(new Error(`${socket}: not a remote's answer`));
      }
      if (answer?.ok === true) resolve(answer.status);
      else reject(new Error(`${socket}: ${String(answer?.error ?? "refused")}`));
    });
  });
}
