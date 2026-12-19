/**
 * A second origin for the `network` tests (docs/plan.md D105): a server that answers every
 * request with `Access-Control-Allow-Origin: *`, as a public API would, so that only the
 * frame's policy decides whether a program may reach it. It also takes a WebSocket at `/ws`,
 * streams one event at `/events`, and serves a one-line script at `/code.js`.
 *
 * It keeps what each request carried, for a test to read:
 *
 *   GET /__seen   the requests since the last read, `{ method, path, host, cookie, referer,
 *                 origin }`, and clears them
 *
 *   node tests/cors-server.ts <port>
 */
import { createServer, type IncomingMessage } from "node:http";
import { WebSocketServer } from "ws";

export interface Seen {
  method: string;
  path: string;
  host: string;
  cookie: string | null;
  referer: string | null;
  origin: string | null;
}

const summarize = (request: IncomingMessage): Seen => ({
  method: request.method ?? "",
  path: new URL(request.url ?? "/", "http://x").pathname,
  host: request.headers.host ?? "",
  cookie: request.headers.cookie ?? null,
  referer: request.headers.referer ?? null,
  origin: request.headers.origin ?? null,
});

export function startCorsServer(port: number) {
  let seen: Seen[] = [];
  const server = createServer((request, response) => {
    const info = summarize(request);
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (info.path === "/__seen") {
      response.writeHead(200, { ...cors, "Content-Type": "application/json" });
      response.end(JSON.stringify(seen));
      seen = [];
      return;
    }
    seen.push(info);
    if (request.method === "OPTIONS") {
      response.writeHead(204, cors);
      response.end();
    } else if (info.path === "/events") {
      response.writeHead(200, { ...cors, "Content-Type": "text/event-stream" });
      response.write("data: hello\n\n");
    } else if (info.path === "/code.js") {
      // `importScripts` asks without CORS: a frame that requires this header is not what refuses it.
      const corp = { "Cross-Origin-Resource-Policy": "cross-origin" };
      response.writeHead(200, { ...cors, ...corp, "Content-Type": "text/javascript" });
      response.end("'code from a listed origin'");
    } else {
      response.writeHead(200, { ...cors, "Content-Type": "text/plain" });
      response.end("data");
    }
  });
  const sockets = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    seen.push(summarize(request));
    sockets.handleUpgrade(request, socket, head, (ws) => ws.send("hello"));
  });
  return new Promise<{ close(): Promise<void> }>((resolve) =>
    server.listen(port, "127.0.0.1", () =>
      resolve({
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      }),
    ),
  );
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 4316);
  await startCorsServer(port);
  console.log(`a CORS-open test server on http://127.0.0.1:${port}`);
}
