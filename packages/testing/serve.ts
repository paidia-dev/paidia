/**
 * A static server for browser tests of a built playgrounds directory
 * (docs/plan.md D68, D69): it serves with `@paidia/core/serve`, applies the
 * directory's `headers.json`, and logs every request so a test can assert
 * what the sandbox fetched (nothing). The host's own headers come from the mode:
 *
 *   full   the page's strict CSP on every path, and `X-Frame-Options: DENY`,
 *          as a host that adds it to every path would (D18): each frame
 *          document's own policy replaces the CSP, and `frame-ancestors 'self'`
 *          overrides the rest
 *   none   no headers at all: the frame must still be contained (D6)
 *   site   a built site with its own policy in a meta element: no page CSP
 *          header
 *
 * The directory at `base` (default `/`) is the playgrounds directory; one at
 * `chat/paidia/` (a nested base, precompressed) is served too when there.
 * `GET /__requests` returns the log and clears it. With `remote`, `GET /__remote` says where it
 * is (`{ url, ticket }`, the harness page reads it) and `GET /__ticket` gives a fresh ticket; the
 * log holds none of the three. Those two answer only a GET for the server's own host
 * (`127.0.0.1:<port>`) from its own pages or from no page: another site, or a name rebound to
 * loopback, gets no ticket.
 *
 * As a command (a Playwright `webServer`), the bin `paidia-test-server` of `@paidia/core`
 * (`serve-cli.ts`), or this file run by Node:
 *
 *   paidia-test-server <dir> <port> <full|none|site> [base]
 *
 * It reads nothing but the directory it serves.
 */
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import { mergeCsp, trustedTypesAdditions } from "../headers/index.ts";
import type { RemoteOptions } from "../conformance/remote-host.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";

export type Mode = "full" | "none" | "site";

export interface TestServerOptions {
  /** The built directory to serve. */
  dir: string;
  /** Default 0: any free port. */
  port?: number;
  /** Default `full`. */
  mode?: Mode;
  /** Where the playgrounds directory is mounted, when it is not the root. */
  base?: string;
  /**
   * Enforce Trusted Types on `full`'s pages (`paidia headers --trusted-types`, D122): the
   * names are the page's own scripts' policies, listed beside the framework's.
   */
  trustedTypes?: readonly string[] | true;
  /**
   * A remote the page's playgrounds may run on (D93), as the kit's `remote` names one: its URL
   * and a fresh ticket for each connection. The server tells the harness page
   * (`packages.test-harness`) of it at `/__remote`, signs each ticket at `/__ticket`, and adds the
   * remote's origin to `full`'s `connect-src`; the remote must take the server's origin.
   */
  remote?: Pick<RemoteOptions, "url" | "ticket">;
}

export interface TestServer {
  url: string;
  /** The requests since the last call, as `METHOD /path`. */
  requests(): string[];
  close(): Promise<void>;
}

const NESTED = "/chat/paidia/";

const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const common = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export function startTestServer(options: TestServerOptions): Promise<TestServer> {
  const { dir, port = 0, mode = "full", base = "/", trustedTypes, remote } = options;
  // The page connects to the remote: its origin, as `paidia headers --connect` adds it.
  const connected =
    remote === undefined
      ? PAGE_CSP
      : mergeCsp(PAGE_CSP, { "connect-src": [new URL(remote.url).origin] });
  const pageCsp =
    trustedTypes === undefined
      ? connected
      : `${connected}; ${mergeCsp("", trustedTypesAdditions(trustedTypes === true ? [] : trustedTypes))}`;
  const siteHeaders = (): Record<string, string> =>
    mode === "none"
      ? {}
      : mode === "site"
        ? common
        : { ...common, "Content-Security-Policy": pageCsp };
  const served = mode === "none" ? { headers: false as const } : { siteHeaders };
  const handlers = [
    ...(existsSync(join(dir, NESTED, "index.json"))
      ? [serveDirectory(join(dir, NESTED), { ...served, base: NESTED, precompressed: true })]
      : []),
    ...(base === "/" ? [] : [serveDirectory(join(dir, base), { ...served, base })]),
    serveDirectory(dir, { ...served, base: "/" }),
  ].map(toNodeHandler);

  let log: string[] = [];
  // `127.0.0.1:<port>` once it listens.
  let self = "";
  // A request for the remote's endpoints from this server's own pages, or from no page.
  const ours = (request: IncomingMessage): number =>
    request.method !== "GET"
      ? 405
      : request.headers.host !== self ||
          (request.headers.origin !== undefined && request.headers.origin !== `http://${self}`)
        ? 403
        : 200;
  const fresh = { ...common, "Cache-Control": "no-store" };
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/__requests") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(log));
      log = [];
      return;
    }
    const ticket = remote?.ticket;
    if (remote && (url.pathname === "/__remote" || (ticket && url.pathname === "/__ticket"))) {
      const status = ours(request);
      if (status !== 200) {
        response.writeHead(status, { ...fresh, "Content-Type": "text/plain" });
        response.end(status === 405 ? "GET only" : "not this server's page");
      } else if (!ticket || url.pathname === "/__remote") {
        response.writeHead(200, { ...fresh, "Content-Type": "application/json" });
        response.end(JSON.stringify({ url: remote.url, ticket: ticket !== undefined }));
      } else
        ticket().then(
          (ticket) => {
            response.writeHead(200, { ...fresh, "Content-Type": "text/plain" });
            response.end(ticket);
          },
          () => {
            response.writeHead(500, { ...fresh, "Content-Type": "text/plain" });
            response.end("no ticket");
          },
        );
      return;
    }
    log.push(`${request.method} ${url.pathname}`);
    const next = (i: number) => {
      const handler = handlers[i];
      if (!handler) {
        response.writeHead(404, siteHeaders());
        response.end("not found");
        return;
      }
      handler(request, response, () => next(i + 1));
    };
    next(0);
  });
  // A connection stays open while its client keeps it: Node's own limit of a few idle seconds cuts
  // a request sent at that moment, which Playwright's `fetch` reports as ECONNRESET.
  server.keepAliveTimeout = 0;
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      self = `127.0.0.1:${bound}`;
      resolve({
        url: `http://127.0.0.1:${bound}`,
        requests: () => {
          const out = log;
          log = [];
          return out;
        },
        // With the connections a browser still holds: Node waits for one that has a request under
        // way, or has had none yet, until the browser ends it.
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}

/** The command: `<dir> <port> <full|none|site> [base]`, each with its default. */
export async function serveCommand(args: readonly string[]): Promise<void> {
  const [dir = ".", portText = "4310", mode = "full", base = "/"] = args;
  const server = await startTestServer({ dir, port: Number(portText), mode: mode as Mode, base });
  console.log(`serving ${dir} on ${server.url} (${mode} headers)`);
}

if (import.meta.main) await serveCommand(process.argv.slice(2));
