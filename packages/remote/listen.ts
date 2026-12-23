// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Puts a remote (./server.ts) on a TCP port: an HTTP server whose `upgrade`
 * goes to `handleUpgrade` and whose `GET <path>info` goes to `handle`. With a
 * sandbox that contains nothing (`unsafe`) it listens on loopback only and
 * makes its own ticket secret, so that only a holder of the secret may start
 * a worker. Requests the remote does not answer go to `fallback`, so that
 * a built directory can be served beside the engines (`paidia serve
 * --engines`, docs/plan.md D71).
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { signRemoteTicket } from "../protocol/index.ts";
import { isLoopbackHost } from "./address.ts";
import { type Control, listenControl } from "./control.ts";
import { type Remote, type RemoteOptions, requestPath, serveEngines } from "./server.ts";

export interface ListenOptions extends Omit<RemoteOptions, "audience"> {
  /**
   * The URL readers reach this remote at (`wss://run.example.org/`), when a
   * proxy stands in front: a ticket's audience. Default: the listen address.
   */
  publicUrl?: string;
  /** The address to listen on (default `127.0.0.1`). */
  host?: string;
  /** The port (default 0: one the system picks). */
  port?: number;
  /**
   * The path of the control socket (`paidia remote status | drain | resume`,
   * ./control.ts): a Unix socket made with mode 0600. Default: none.
   */
  control?: string;
  /** Answers every HTTP request that is not the remote's own (default: 404). */
  fallback?: (request: IncomingMessage, response: ServerResponse) => void;
}

export interface Listening {
  remote: Remote;
  /** `ws://127.0.0.1:<port>/`: the remote's own URL, and a ticket's audience. */
  url: string;
  /** The ticket secret: given, or made at start for an unsafe sandbox. */
  secret: Uint8Array | undefined;
  /** A ticket for this remote (needs a secret). */
  ticket(options?: { subject?: string; ttlSeconds?: number }): Promise<string>;
  close(): Promise<void>;
}

export async function listen(options: ListenOptions): Promise<Listening> {
  const host = options.host ?? "127.0.0.1";
  const { sandbox, fallback, publicUrl, control: controlPath, ...remoteOptions } = options;
  if (sandbox.unsafe && !isLoopbackHost(host))
    throw new Error(
      `the ${sandbox.name} sandbox listens on loopback only, not on ${host}: it contains nothing`,
    );
  const tickets =
    options.tickets ??
    (sandbox.unsafe ? { secret: new Uint8Array(randomBytes(32)), required: true } : undefined);
  const server = createServer();
  server.headersTimeout = 10_000;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, resolve);
  });
  const { port } = server.address() as AddressInfo;
  const url = `ws://${host.includes(":") ? `[${host}]` : host}:${port}${options.path ?? "/"}`;
  let remote: Remote;
  try {
    remote = await serveEngines({
      ...remoteOptions,
      sandbox,
      ...(tickets ? { tickets } : {}),
      audience: publicUrl ?? url,
    });
  } catch (error) {
    await new Promise((closed) => server.close(closed));
    throw error;
  }
  let controlSocket: Control | undefined;
  try {
    if (controlPath !== undefined) controlSocket = await listenControl(controlPath, remote);
  } catch (error) {
    await remote.close();
    server.close();
    throw error;
  }
  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => {});
    try {
      if (remote.handleUpgrade(request, socket, head)) return;
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    } catch {
      // An upgrade the remote cannot read ends its own socket only.
    }
    socket.destroy();
  });
  const reject = (response: ServerResponse, status: number) => {
    if (!response.headersSent) response.writeHead(status, { Connection: "close" });
    response.end();
  };
  server.on("request", async (request, response) => {
    try {
      // Only a GET in origin form can be the remote's; anything else is the fallback's.
      const target = request.method === "GET" ? requestPath(request.url) : undefined;
      const answer =
        target === undefined || request.url === undefined
          ? undefined
          : await remote.handle(new Request(new URL(request.url, "http://placeholder")));
      if (!answer) {
        if (fallback) fallback(request, response);
        else response.writeHead(404).end();
        return;
      }
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(await answer.text());
    } catch {
      reject(response, 400);
    }
  });
  server.on("clientError", (_error, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    else socket.destroy();
  });
  return {
    remote,
    url,
    secret: tickets?.secret,
    ticket: async (ticketOptions = {}) => {
      if (!tickets) throw new Error("this remote has no ticket secret");
      return signRemoteTicket(tickets.secret, {
        ttlSeconds: ticketOptions.ttlSeconds ?? 60,
        audience: publicUrl ?? url,
        ...(ticketOptions.subject === undefined ? {} : { subject: ticketOptions.subject }),
      });
    },
    close: async () => {
      await controlSocket?.close();
      await remote.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
