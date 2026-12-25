// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Puts a remote (./server.ts) on a TCP port: an HTTP server whose `upgrade`
 * goes to `handleUpgrade` and whose `GET <path>info` goes to `handle`. With a
 * sandbox that contains nothing (`unsafe`) it listens on loopback only and
 * makes its own ticket secret, so that only a holder of the secret may start
 * a worker. Requests the remote does not answer go to `fallback`, so that
 * a site can be served beside the engines (`paidia-remote --site`, ./site.ts): its pages get
 * tickets of that secret, in a browser that brought the key the command printed.
 *
 * The control socket is taken first and given back last: a start that finds another remote on it
 * ends before it touches the cgroup, whose jails are the other's (D239). The port opens last, once
 * an engine can start: until then a connection is refused, never left waiting, and whatever is
 * wrong has ended the start.
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { signRemoteTicket } from "../protocol/index.ts";
import { isLoopbackAddress } from "./address.ts";
import { listenControl } from "./control.ts";
import type { Constants } from "./limits.ts";
import { logTo, seconds } from "./log.ts";
import {
  type Remote,
  type RemoteOptions,
  requestPath,
  serveWith,
  type Tickets,
  VERSION,
} from "./server.ts";
import { TICKETS_UNSAID } from "./settings.ts";
import { SITE_REMOTE_PATH, type Site, siteHandler } from "./site.ts";

export interface ListenOptions extends Omit<RemoteOptions, "publicUrl" | "tickets"> {
  /**
   * Who may start an engine (`RemoteOptions.tickets`). Left out only with a jail that holds
   * nothing (`unsafeProcess`), which then makes a secret of its own: `Listening.secret`.
   */
  tickets?: Tickets | "off";
  /**
   * The URL readers reach this remote at (`wss://run.example.org/`), when a
   * proxy stands in front: what a ticket's `aud` must equal. Default: the listen address.
   */
  publicUrl?: string;
  /** The address to listen on (default `127.0.0.1`). */
  host?: string;
  /** The port (default 0: one the system picks). */
  port?: number;
  /**
   * The path of the control socket (`paidia-remote status`, ./control.ts): a Unix socket made
   * with mode 0600. Default: none.
   */
  controlSocket?: string;
  /** Answers every HTTP request that is not the remote's own (default: 404). */
  fallback?: (request: IncomingMessage, response: ServerResponse) => void;
}

export interface Listening {
  remote: Remote;
  /** Where it listens: `ws://127.0.0.1:<port>/`. */
  url: string;
  /** The ticket secret: given, or made at start for an unsafe sandbox. */
  secret: Uint8Array | undefined;
  /** A ticket for this remote (needs a secret). */
  ticket(options?: { subject?: string; ttlSeconds?: number }): Promise<string>;
  close(): Promise<void>;
}

/** A remote on a port of its own. */
export const listen = (options: ListenOptions): Promise<Listening> => listenWith(options, {});

/** What only this package's own command and tests ask for. */
export interface Inner {
  /** Some of the constants with another number: for the tests. */
  constants?: Partial<Constants>;
  /** A built site to serve beside the remote (./site.ts); the remote is then under `/remote/`. */
  site?: Site;
}

/** `listen`, with what the command and the tests ask for besides. */
export async function listenWith(
  options: ListenOptions,
  { constants = {}, site }: Inner,
): Promise<Listening> {
  const began = Date.now();
  const host = options.host ?? "127.0.0.1";
  const { sandbox, publicUrl, controlSocket: controlPath, ...remoteOptions } = options;
  const path = site === undefined ? (options.path ?? "/") : SITE_REMOTE_PATH;
  const loopback = host === "localhost" || isLoopbackAddress(host);
  if (sandbox.unsafe && !loopback)
    throw new Error(
      `the ${sandbox.name} jail listens on loopback only, not on ${host}: it contains nothing`,
    );
  if (site !== undefined && !loopback)
    throw new Error(
      `a site is served on loopback only, not on ${host}: it is for this machine's own browser`,
    );
  const tickets: Tickets | "off" | undefined =
    options.tickets ??
    (sandbox.unsafe || site !== undefined
      ? { secret: new Uint8Array(randomBytes(32)) }
      : undefined);
  if (tickets === undefined) throw new Error(TICKETS_UNSAID);
  const signing = tickets === "off" ? undefined : tickets;
  const log = logTo(options.log);
  const server = createServer();
  server.headersTimeout = 10_000;
  // Known once it listens, which is last: nobody connects before the rest is ready.
  let port = options.port ?? 0;
  const own = () => `${host.includes(":") ? `[${host}]` : host}:${port}`;
  const url = () => `ws://${own()}${path}`;
  const reachedAt = () => publicUrl ?? url();
  const ticket: Listening["ticket"] = async ({ subject, ttlSeconds = 60 } = {}) => {
    if (!signing) throw new Error("this remote has no ticket secret");
    return signRemoteTicket(signing.secret, {
      ttlSeconds,
      audience: reachedAt(),
      ...(subject === undefined ? {} : { subject }),
    });
  };
  const fallback =
    site === undefined
      ? options.fallback
      : await siteHandler(site, () => port, signing && (() => ticket()));
  const origins = [...options.origins];
  let running: Remote | undefined;
  const controlSocket =
    controlPath === undefined ? undefined : await listenControl(controlPath, () => running);
  const { remote, fit } = await serveWith(
    { ...remoteOptions, path, origins, sandbox, tickets, publicUrl: reachedAt },
    constants,
  ).catch(async (error: unknown) => {
    await controlSocket?.close();
    throw error;
  });
  // This server speaks no TLS, so something in front of it does.
  if (
    publicUrl !== undefined &&
    /^wss:/i.test(publicUrl) &&
    !options.trustedProxies?.length &&
    !sandbox.unsafe
  )
    log({
      event: "warning",
      message:
        "publicUrl is wss:, so a proxy is in front, and trustedProxies names none: add its address, or all who come through it count as one reader",
    });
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
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
  } catch (error) {
    await remote.close();
    await controlSocket?.close();
    throw error;
  }
  running = remote;
  port = (server.address() as AddressInfo).port;
  // The remote reads the list at each connection: the site's own pages are among those that may.
  if (site !== undefined) origins.push(`http://${own()}`, `http://localhost:${port}`);
  const { limits, maintenance } = remote.status();
  log({
    event: "start",
    version: VERSION,
    listen: url(),
    publicUrl: reachedAt(),
    jail: sandbox.name,
    tickets: signing === undefined ? "off" : signing.required === false ? "optional" : "required",
    maintenance,
    engines: remote.engines(),
    jails: limits.jails,
    totalMemoryMiB: limits.totalMemoryMiB,
    totalPids: limits.totalPids,
    fit,
  });
  return {
    remote,
    url: url(),
    secret: signing?.secret,
    ticket,
    close: async () => {
      await remote.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await controlSocket?.close();
      log({ event: "stop", wallSeconds: seconds(Date.now() - began) });
    },
  };
}
