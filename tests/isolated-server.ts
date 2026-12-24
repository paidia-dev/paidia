/**
 * A test server for a site that isolates its pages whole (docs/hosts.md, "Threads"): a built
 * directory with the two headers that do it, COOP and COEP, on every path, at a free port. With
 * `netlify`, as that host sends them: from a `_headers` file of the site's rule for every path, one that
 * leaves out `/open.html`, and the rendered rules.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { readAt, readingsOf } from "../packages/build/header-readings.ts";
import { parseHeadersFile } from "../packages/build/verify.ts";
import { renderFor, validateHeadersData } from "../packages/headers/index.ts";
import { type Handler, serveDirectory, toNodeHandler } from "../packages/serve/index.ts";
import type { TestServer } from "../packages/testing/serve.ts";

const ISOLATED = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

function netlify(dir: string): Handler {
  const data = validateHeadersData(JSON.parse(readFileSync(join(dir, "headers.json"), "utf8")));
  const file = [
    "/*",
    ...Object.entries(ISOLATED).map(([name, value]) => `  ${name}: ${value}`),
    "/open.html",
    ...Object.keys(ISOLATED).map((name) => `  ${name}: unsafe-none`),
    renderFor("netlify", data, { base: "/" }),
  ].join("\n");
  const readings = readingsOf("netlify", parseHeadersFile(file).blocks);
  const files = serveDirectory(dir, { base: "/", headers: false });
  return async (request) => {
    const answer = await files(request);
    const [sent] = readAt(new URL(request.url).pathname, readings);
    for (const [name, value] of Object.entries(sent?.headers ?? {}))
      answer?.headers.set(name, value);
    return answer;
  };
}

export async function serveIsolated(dir: string, host?: "netlify"): Promise<TestServer> {
  const serve = toNodeHandler(
    host === "netlify"
      ? netlify(dir)
      : serveDirectory(dir, { base: "/", siteHeaders: () => ISOLATED }),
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
