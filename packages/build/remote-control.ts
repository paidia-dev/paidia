/**
 * `paidia remote status | drain | resume` (docs/plan.md D93): the client of the
 * remote's control socket. The socket and its one-line JSON are the remote's
 * (`packages/remote/control.ts`, AGPL); this side only speaks them, so it is
 * MIT OR Apache-2.0 like the rest of the framework, is in the npm package, and
 * imports nothing of the remote.
 */
import { createConnection } from "node:net";

/** Where the NixOS module puts the socket; `PAIDIA_REMOTE_SOCKET` or `--socket` says another. */
export const DEFAULT_CONTROL_SOCKET = "/run/paidia-remote/control.sock";

export const REMOTE_COMMANDS = ["status", "drain", "resume"] as const;
export type RemoteCommand = (typeof REMOTE_COMMANDS)[number];

/** The remote's state, as the socket answers. */
export interface RemoteStatus {
  maintenance: boolean;
  sessions: number;
}

/** Sends one command; resolves with the remote's state, rejects with what it or the socket said. */
export function remoteControl(
  socket: string,
  command: RemoteCommand,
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
            ? `${socket}: no remote is listening (is the service running, and --control set?)`
            : error.code === "EACCES"
              ? `${socket}: not allowed: the socket is for the service's own user (try sudo -u <service user>)`
              : `${socket}: ${error.message}`,
        ),
      ),
    );
    connection.on("connect", () => connection.write(`${JSON.stringify({ command })}\n`));
    connection.on("data", (chunk: string) => {
      received += chunk;
    });
    connection.on("end", () => {
      let answer: { ok?: unknown; error?: unknown; maintenance?: unknown; sessions?: unknown };
      try {
        answer = JSON.parse(received) as typeof answer;
      } catch {
        return reject(new Error(`${socket}: not a remote's answer`));
      }
      if (answer.ok === true && typeof answer.maintenance === "boolean")
        resolve({ maintenance: answer.maintenance, sessions: Number(answer.sessions) || 0 });
      else reject(new Error(`${socket}: ${String(answer.error ?? "refused")}`));
    });
  });
}

/** One line for a person: `serving, 3 sessions` or `maintenance (new sessions refused), 1 session`. */
export function describeStatus(status: RemoteStatus): string {
  const sessions = `${status.sessions} session${status.sessions === 1 ? "" : "s"}`;
  return `${status.maintenance ? "maintenance (new sessions are refused)" : "serving"}, ${sessions}`;
}
