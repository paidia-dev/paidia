// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The control socket (docs/plan.md D93): a Unix socket in the service's runtime
 * directory, mode 0600, so that only the service's own user (and root) reaches
 * it. `paidia remote status | drain | resume` talk to it. One request is one
 * line of JSON, `{"command":"status"|"drain"|"resume"}`; the answer is one line,
 * the remote's state, `{"ok":true,"maintenance":boolean,"sessions":number}` or
 * `{"ok":false,"error":"..."}`, and the connection closes.
 *
 * `drain` turns maintenance on: new sessions are refused with 4503
 * `maintenance`, the sessions that run finish. `resume` turns it off. Neither
 * ends a session; stopping the service does (`Remote.drain`).
 */
import { chmod, lstat, unlink } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import type { Remote } from "./server.ts";

/** The commands the socket knows. */
export const CONTROL_COMMANDS = ["status", "drain", "resume"] as const;
export type ControlCommand = (typeof CONTROL_COMMANDS)[number];

/** What the socket answers. */
export type ControlAnswer =
  | { ok: true; maintenance: boolean; sessions: number }
  | { ok: false; error: string };

/** A request longer than this is not one of ours. */
const MAX_REQUEST = 1024;

/** Answers one command against a remote: the socket's logic, without the socket. */
export function control(remote: Remote, line: string): ControlAnswer {
  let command: unknown;
  try {
    command = (JSON.parse(line) as { command?: unknown } | null)?.command;
  } catch {
    return { ok: false, error: "a request is one line of JSON" };
  }
  if (!CONTROL_COMMANDS.includes(command as ControlCommand))
    return { ok: false, error: `command is one of ${CONTROL_COMMANDS.join(", ")}` };
  if (command === "drain") remote.setMaintenance(true);
  else if (command === "resume") remote.setMaintenance(false);
  return { ok: true, maintenance: remote.maintenance(), sessions: remote.sessions() };
}

export interface Control {
  /** The socket's path. */
  path: string;
  close(): Promise<void>;
}

/**
 * Listens on `path`. A socket file a crashed predecessor left is removed first (a
 * file that is not a socket is never removed: the call fails). The file is made
 * with mode 0600.
 */
export async function listenControl(path: string, remote: Remote): Promise<Control> {
  const existing = await lstat(path).catch(() => undefined);
  if (existing) {
    if (!existing.isSocket()) throw new Error(`${path} exists and is not a socket`);
    await unlink(path);
  }
  const server: Server = createServer((connection) => {
    let buffered = "";
    connection.setEncoding("utf8");
    connection.setTimeout(5000, () => connection.destroy());
    connection.on("error", () => {});
    connection.on("data", (chunk: string) => {
      buffered += chunk;
      const end = buffered.indexOf("\n");
      if (end < 0 && buffered.length <= MAX_REQUEST) return;
      const line = end < 0 ? "" : buffered.slice(0, end);
      buffered = "";
      const answer: ControlAnswer =
        end < 0 ? { ok: false, error: "a request is one line" } : control(remote, line);
      connection.end(`${JSON.stringify(answer)}\n`);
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
