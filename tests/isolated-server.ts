/**
 * A test server for a site that isolates its pages whole (docs/hosts.md, "Threads"): a built
 * directory with the two headers that do it, COOP and COEP, on every path, at a free port.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { serveDirectory, toNodeHandler } from "../packages/serve/index.ts";
import type { TestServer } from "../packages/testing/serve.ts";

export async function serveIsolated(dir: string): Promise<TestServer> {
  const serve = toNodeHandler(
    serveDirectory(dir, {
      base: "/",
      siteHeaders: () => ({
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      }),
    }),
  );
  const log: string[] = [];
  const server = createServer((request, response) => {
    log.push(`${request.method} ${request.url}`);
    serve(request, response, () => {
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests: () => log.splice(0),
    async close() {
      const ended = new Promise<void>((resolve) => server.close(() => resolve()));
      // `close()` waits for a connection a browser opened ahead, with no request yet.
      server.closeAllConnections();
      await ended;
    },
  };
}
