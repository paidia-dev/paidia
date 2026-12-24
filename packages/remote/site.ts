// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A built site beside a remote on one port of this machine (`paidia-remote --site <dir>`), to try
 * engines in a browser before a proxy joins the two. The remote answers under `/remote/`, and
 * `GET /remote/ticket` gives the site's own pages a ticket, which in production the site's
 * backend signs.
 *
 * Reaching the port is not enough for a ticket: every account and program of the machine can do
 * that. The command prints the site's address with a key in it (`/remote/enter?key=…`); a browser
 * that opens it gets a cookie, and only a request with that cookie gets a ticket. A browser keeps
 * one cookie jar for all ports of a host: a page from another port of this machine, opened in the
 * same browser meanwhile, is sent the cookie when it asks for a path under `/remote/`.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { isLoopbackHost } from "./address.ts";

/** Where the remote answers beside a site, and where its pages fetch a ticket. */
export const SITE_REMOTE_PATH = "/remote/";
const TICKET_PATH = `${SITE_REMOTE_PATH}ticket`;
/** Where a browser brings the key, and gets its cookie. */
const ENTER_PATH = `${SITE_REMOTE_PATH}enter`;

/** A site beside a remote: its directory, and the key that the command prints. */
export interface Site {
  directory: string;
  key: string;
}

/** A new key: 128 bits, as hex. */
export const siteKey = (): string => randomBytes(16).toString("hex");

/** The address to open in a browser: the site's, by way of its key. `url` is the remote's (`ws://…/remote/`). */
export const siteAddress = (url: string, key: string): string =>
  `${new URL(ENTER_PATH, url.replace("ws:", "http:")).href}?key=${key}`;

/** Whether two words are the same, in a time that says nothing of where they differ. */
function same(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The value of the cookie `name` in a request; undefined if it has none. */
function cookieOf(request: IncomingMessage, name: string): string | undefined {
  for (const pair of (request.headers.cookie ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

/** How deep a site's tree is searched: a link may lead back up. */
const DEPTH = 8;

/**
 * The built playgrounds directories in `dir`, each as its path in the site (`/paidia/`): one has
 * `headers.json` beside its `index.json`, and none inside it. Links are followed.
 */
async function playgroundsIn(dir: string, path = "/", depth = 0): Promise<string[]> {
  const names = await readdir(dir);
  if (names.includes("headers.json") && names.includes("index.json")) return [path];
  if (depth === DEPTH) return [];
  const found = await Promise.all(
    names.map(async (name) =>
      (await stat(join(dir, name)).catch(() => undefined))?.isDirectory()
        ? playgroundsIn(join(dir, name), `${path}${name}/`, depth + 1)
        : [],
    ),
  );
  return found.flat();
}

/**
 * Answers a site's requests; a playgrounds directory's files with the headers its host sends.
 * `ticket` signs one for a browser that brought the key; `port`, read at each request, names its
 * cookie, since a browser keeps one jar for all ports of a host.
 */
export async function siteHandler(
  { directory, key }: Site,
  port: () => number,
  ticket: (() => Promise<string>) | undefined,
): Promise<(request: IncomingMessage, response: ServerResponse) => void> {
  const index = await stat(join(directory, "index.html")).catch(() => undefined);
  if (!index?.isFile())
    throw new Error(`${directory}: no index.html: --site is a built site's directory`);
  const handlers = [
    ...(await playgroundsIn(directory)).map((base) =>
      serveDirectory(join(directory, base), { base, precompressed: true }),
    ),
    serveDirectory(directory, { headers: false }),
  ].map(toNodeHandler);
  const refuse = (response: ServerResponse, why: string) =>
    response.writeHead(403, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end(why);
  return (request, response) => {
    const cookie = `paidia-site-${port()}`;
    // A page on another name must not reach this port (DNS rebinding), nor a proxy's readers.
    if (
      !isLoopbackHost(request.headers.host) ||
      request.headers["x-forwarded-for"] !== undefined ||
      request.headers["forwarded"] !== undefined
    ) {
      refuse(response, "this server is for this machine's own browser");
      return;
    }
    const url = new URL(request.url ?? "/", "http://placeholder");
    if (request.method === "GET" && url.pathname === ENTER_PATH) {
      if (!same(url.searchParams.get("key") ?? "", key)) {
        refuse(response, "not this site's key: open the address that paidia-remote printed");
        return;
      }
      response
        .writeHead(303, {
          Location: "/",
          "Set-Cookie": `${cookie}=${key}; Path=${SITE_REMOTE_PATH}; HttpOnly; SameSite=Strict`,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        })
        .end();
      return;
    }
    if (request.method === "GET" && request.url === TICKET_PATH && ticket) {
      if (!same(cookieOf(request, cookie) ?? "", key)) {
        refuse(
          response,
          "no ticket for a browser without the key: open the address that paidia-remote printed",
        );
        return;
      }
      void ticket().then((text) => {
        response.writeHead(200, {
          "Content-Type": "text/plain",
          "Cache-Control": "no-store",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        response.end(text);
      });
      return;
    }
    const next = (i: number): void => {
      const handler = handlers[i];
      if (handler) handler(request, response, () => next(i + 1));
      else response.writeHead(404).end("not found");
    };
    next(0);
  };
}
