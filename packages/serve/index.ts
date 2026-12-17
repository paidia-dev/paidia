/**
 * Serves a built playgrounds directory (docs/plan.md D68), with the headers
 * a host would send: for the Astro dev server, for tests, for a small host
 * of one's own. Node only, no dependency.
 *
 *   const handle = serveDirectory(dir, { base: "/paidia/" });
 *   const response = await handle(new Request(url));   // undefined: not ours
 *   createServer(toNodeHandler(handle));
 *
 * Each response carries what `headers.json` says for its path (rendered for
 * `base`, as `paidia headers` does), after `siteHeaders`: the headers a
 * site sends everywhere, which a rule may detach, as on a host. So a frame
 * document gets its own policy here too. A rule's pattern is read as a host
 * reads it, by the matcher `paidia verify` uses (`headersAt` of
 * `packages/headers`).
 *
 * `htmlHandling: "cloudflare"` serves `x.html` at `x` and redirects the
 * `.html` request there, as Cloudflare and Netlify do, and matches headers
 * on the path served. With `precompressed`, a browser that accepts brotli
 * gets `<file>.br` where it exists.
 *
 * The directory is read as a static tree: what is outside `base`, or not a
 * file under the directory, is not answered; nor is a path that normalising
 * changes (`//`, `/./`, a `%2f..%2f`), so a file is only sent at the path
 * its rules name, with their headers. `paidia serve` is the
 * command for it; an `--engines <dir>` option may later add engines that run
 * on this server (D71).
 */
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, posix, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import {
  type HeadersData,
  headersAt,
  normaliseBase,
  type Rule,
  rulesFor,
  validateHeadersData,
} from "../headers/index.ts";

export interface ServeOptions {
  /** Where the directory is served, with slashes at both ends (default `/`). */
  base?: string;
  /** `cloudflare`: `x.html` is served at `x` (default `none`). */
  htmlHandling?: "none" | "cloudflare";
  /** Serve `<file>.br` to a browser that accepts it. */
  precompressed?: boolean;
  /** Who may frame the frame documents (default `'self'`). */
  frameAncestors?: string;
  /** `detach` removes `X-Frame-Options` from the frames (default `keep`). */
  xFrameOptions?: "keep" | "detach";
  /** Who may frame the framed embed's page, `embed/` (default `*`, D101). */
  embedAncestors?: string;
  /** Send no header rule of the directory (the file types only). */
  headers?: false;
  /** What the site sends on every path, before the directory's rules. */
  siteHeaders?: (pathname: string) => Record<string, string>;
}

export type Handler = (request: Request) => Promise<Response | undefined>;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
};

/** The type of a file by its extension (a part by its file's). */
export function contentType(file: string): string {
  const name = file.replace(/\.part\d+$/, "");
  return TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";
}

const exists = async (file: string) => (await stat(file).catch(() => undefined))?.isFile() ?? false;

export function serveDirectory(directory: string, options: ServeOptions = {}): Handler {
  const dir = resolve(directory);
  const base = normaliseBase(options.base ?? "/");
  const cloudflare = options.htmlHandling === "cloudflare";
  let rules: Promise<Rule[]> | undefined;
  const load = (): Promise<Rule[]> => {
    rules ??= readFile(join(dir, "headers.json"), "utf8").then(
      (text) => {
        const data: HeadersData = validateHeadersData(JSON.parse(text));
        return rulesFor(data, {
          base,
          ...(options.frameAncestors === undefined
            ? {}
            : { frameAncestors: options.frameAncestors }),
          ...(options.xFrameOptions === undefined ? {} : { xFrameOptions: options.xFrameOptions }),
          ...(options.embedAncestors === undefined
            ? {}
            : { embedAncestors: options.embedAncestors }),
        });
      },
      // A directory without headers.json (hand-made) has no rules.
      () => [],
    );
    return rules;
  };

  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return undefined;
    const url = new URL(request.url);
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return undefined;
    }
    // One path per file: another spelling of it would be sent without the rules of its path.
    if (!pathname.startsWith(base) || posix.normalize(pathname) !== pathname) return undefined;
    const relative = normalize(pathname.slice(base.length));
    if (relative.startsWith("..") || relative.includes("\0")) return undefined;
    const root = join(dir, relative);
    if (root !== dir && !root.startsWith(dir + sep)) return undefined;

    // The file a path names, and where HTML handling sends a request instead.
    let file: string | undefined;
    if (pathname.endsWith("/")) {
      const index = join(root, "index.html");
      if (await exists(index)) file = index;
    } else if (cloudflare && pathname.endsWith(".html") && (await exists(root))) {
      const target = pathname.endsWith("/index.html")
        ? pathname.slice(0, -"index.html".length)
        : pathname.slice(0, -".html".length);
      return new Response(null, { status: 308, headers: { Location: target + url.search } });
    } else if (await exists(root)) file = root;
    else if (cloudflare && (await exists(`${root}.html`))) file = `${root}.html`;
    if (file === undefined) return undefined;

    const headers = new Headers({ "Content-Type": contentType(file) });
    const rendered = headersAt(
      pathname,
      options.headers === false ? [] : await load(),
      options.siteHeaders?.(pathname),
    );
    for (const [name, value] of Object.entries(rendered)) headers.set(name, value);

    let served = file;
    if (options.precompressed && /\bbr\b/.test(request.headers.get("accept-encoding") ?? "")) {
      if (await exists(`${file}.br`)) {
        served = `${file}.br`;
        headers.set("Content-Encoding", "br");
      }
      headers.append("Vary", "Accept-Encoding");
    }
    headers.set("Content-Length", String((await stat(served)).size));
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    return new Response(Readable.toWeb(createReadStream(served)) as ReadableStream, {
      status: 200,
      headers,
    });
  };
}

/** Adapts a handler to Node's `http`: an answer is sent, `next` (or a 404) when it has none. */
export function toNodeHandler(
  handler: Handler,
): (request: IncomingMessage, response: ServerResponse, next?: () => void) => void {
  return (incoming, outgoing, next) => {
    const host = incoming.headers.host ?? "localhost";
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers))
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    handler(
      new Request(new URL(incoming.url ?? "/", `http://${host}`), {
        method: incoming.method ?? "GET",
        headers,
      }),
    ).then(
      (answer) => {
        if (!answer) {
          if (next) next();
          else {
            outgoing.writeHead(404, { "Content-Type": "text/plain" });
            outgoing.end("not found");
          }
          return;
        }
        // Several values of one header go out as several lines (Vary, Set-Cookie).
        outgoing.writeHead(answer.status, [...answer.headers].flat());
        if (!answer.body) outgoing.end();
        else Readable.fromWeb(answer.body as never).pipe(outgoing);
      },
      (error: unknown) => {
        if (next) next();
        else {
          outgoing.writeHead(500, { "Content-Type": "text/plain" });
          outgoing.end(String(error));
        }
      },
    );
  };
}
