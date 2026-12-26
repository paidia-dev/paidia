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
 * on the path served. In a directory built with `--precompress`, which its `headers.json` records, a
 * browser gets `<file>.br` or `<file>.gz` where it accepts the encoding and the file exists.
 *
 * Every file has an `ETag`, from its content, and a request that names it gets 304. A directory that
 * is not there, or whose `headers.json` cannot be read, is an error at the call: frames sent without
 * their rules would lose their policy header. A directory without a `headers.json` has no rules.
 *
 * The directory is read as a static tree: what is outside `base`, or not a
 * file under the directory, is not answered; nor is a path that normalising
 * changes (`//`, `/./`, a `%2f..%2f`), so a file is only sent at the path
 * its rules name, with their headers. No request ends the server (`toNodeHandler`), and its `Host`
 * header plays no part. `paidia serve` is the command for it.
 */
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, posix, resolve, sep } from "node:path";
import { type Duplex, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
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

/** The rules of the directory's `headers.json`, none where it has no such file. */
function readRules(dir: string, base: string, options: ServeOptions): Rule[] {
  let text: string;
  try {
    text = readFileSync(join(dir, "headers.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const { frameAncestors, xFrameOptions, embedAncestors } = options;
  let data: ReturnType<typeof validateHeadersData>;
  try {
    data = validateHeadersData(JSON.parse(text));
  } catch (error) {
    throw new Error(
      `${dir}: ${error instanceof SyntaxError ? "headers.json: " : ""}${(error as Error).message}`,
    );
  }
  return rulesFor(data, {
    base,
    ...(frameAncestors === undefined ? {} : { frameAncestors }),
    ...(xFrameOptions === undefined ? {} : { xFrameOptions }),
    ...(embedAncestors === undefined ? {} : { embedAncestors }),
  });
}

/**
 * Gives a file's `ETag`: the hash of its content, since a time or a size does not tell two builds
 * apart (every file of the Nix store has one time, and two `index.json` may be equally long). It is
 * read once and again when the file changes.
 */
function tagger(): (file: string) => Promise<string> {
  const known = new Map<string, { version: string; tag: Promise<string> }>();
  const read = async (file: string) => {
    const hash = createHash("sha256");
    await pipeline(createReadStream(file), hash);
    return `"${hash.digest("base64url").slice(0, 22)}"`;
  };
  return async (file) => {
    const { ino, size, mtimeNs, ctimeNs } = await stat(file, { bigint: true });
    const version = [ino, size, mtimeNs, ctimeNs].join(" ");
    let found = known.get(file);
    if (found?.version !== version) {
      found = { version, tag: read(file) };
      known.set(file, found);
      found.tag.catch(() => known.delete(file));
    }
    return found.tag;
  };
}

/** Whether an `If-None-Match` names the tag: `*`, or a list in which `W/` does not count. */
const names = (header: string | null, tag: string): boolean =>
  header
    ?.split(",")
    .map((one) => one.trim().replace(/^W\//, ""))
    .some((one) => one === "*" || one === tag) ?? false;

/** The encodings of a file's siblings, the smaller first. */
const SIBLINGS = [
  ["br", ".br"],
  ["gzip", ".gz"],
] as const;

/** Whether an `Accept-Encoding` takes the encoding: named, and not with `q=0`. */
const accepts = (header: string, encoding: string): boolean =>
  header.split(",").some((one) => {
    const [name, q] = one.split(";").map((part) => part.trim().toLowerCase());
    return name === encoding && !/^q\s*=\s*0(?:\.0*)?$/.test(q ?? "");
  });

export function serveDirectory(directory: string, options: ServeOptions = {}): Handler {
  const dir = resolve(directory);
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`${dir} is not a directory`);
  const base = normaliseBase(options.base ?? "/");
  const cloudflare = options.htmlHandling === "cloudflare";
  const rules = options.headers === false ? [] : readRules(dir, base, options);
  const precompressed = rules.some((rule) => rule.precompressed);
  const tagOf = tagger();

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
    const rendered = headersAt(pathname, rules, options.siteHeaders?.(pathname));
    for (const [name, value] of Object.entries(rendered)) headers.set(name, value);

    let served = file;
    if (precompressed) {
      const accepted = request.headers.get("accept-encoding") ?? "";
      for (const [encoding, extension] of SIBLINGS)
        if (accepts(accepted, encoding) && (await exists(`${file}${extension}`))) {
          served = `${file}${extension}`;
          headers.set("Content-Encoding", encoding);
          break;
        }
      headers.append("Vary", "Accept-Encoding");
    }
    const tag = await tagOf(served);
    headers.set("ETag", tag);
    if (names(request.headers.get("if-none-match"), tag)) {
      for (const name of ["Content-Type", "Content-Encoding"]) headers.delete(name);
      return new Response(null, { status: 304, headers });
    }
    headers.set("Content-Length", String((await stat(served)).size));
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    const body = createReadStream(served);
    // Before the answer begins: a file that cannot be opened is a failure, not a body cut short.
    await once(body, "open");
    return new Response(Readable.toWeb(body) as ReadableStream, { status: 200, headers });
  };
}

/**
 * The path and query a request asks for, or undefined where its target is no path and no URL. The host
 * is left out: what the request says of it counts for nothing.
 */
function targetOf(url: string): string | undefined {
  try {
    // Joined, not resolved: `//host/x` is a path here.
    const { pathname, search } = new URL(url.startsWith("/") ? `http://localhost${url}` : url);
    return pathname.startsWith("/") ? pathname + search : undefined; // `data:x`
  } catch {
    return undefined;
  }
}

/** The methods a web `Request` refuses, so that no handler can answer them. */
const FORBIDDEN = new Set(["CONNECT", "TRACE", "TRACK"]);

/** Node's request as a web one, for the path and query it asks for. */
function requestOf({ method, headers: given }: IncomingMessage, target: string): Request {
  const headers = new Headers();
  // HTTP/2 puts the method and the path among the headers, as `:method` and `:path`.
  for (const [name, value] of Object.entries(given))
    if (value !== undefined && !name.startsWith(":"))
      headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  return new Request(`http://localhost${target}`, { method: method ?? "GET", headers });
}

/** The headers of one connection, which HTTP/2 must not carry (RFC 9113, 8.2.2): Node.js throws on them. */
const OF_CONNECTION = [
  "connection",
  "http2-settings",
  "keep-alive",
  "proxy-connection",
  "te",
  "transfer-encoding",
  "upgrade",
];

/** An answer's headers as its protocol may send them: the answer of a `fetch()` has those of its connection. */
function sendable(headers: Headers, http2: boolean): [string, string][] {
  if (!http2) return [...headers];
  const named = (headers.get("connection") ?? "").toLowerCase().split(",");
  const left = new Set([...OF_CONNECTION, ...named.map((name) => name.trim())]);
  return [...headers].filter(([name]) => !left.has(name));
}

/**
 * Adapts a handler to Node's `http`: an answer is sent, `next` (or a 404) when it has none. A request
 * over HTTP/2, as Vite's development server passes it on, is answered alike, without the headers that
 * belong to one connection. One that is no URL gets
 * 400. A failure gets 500, with nothing of its cause, which goes to the standard error: `next` is not
 * asked, since what it sends would lack the directory's headers. An answer whose body fails is cut short,
 * and the cause goes there too. An answer's body is closed when the reader leaves, before its first byte
 * too; what fails after that is not logged.
 */
export function toNodeHandler(
  handler: Handler,
): (request: IncomingMessage, response: ServerResponse, next?: () => void) => void {
  return (incoming, outgoing, next) => {
    // HTTP/2's answer keeps from `pipeline` that it is closed, before this call or after.
    const { stream } = outgoing as { stream?: Duplex };
    if (outgoing.destroyed || stream?.destroyed) return;
    const left = new AbortController();
    outgoing.once("close", () => left.abort());
    // Over HTTP/2 the stream is closed a moment before its answer says so.
    const gone = () => left.signal.aborted || stream?.destroyed === true;
    let brokeOff = false;
    const given = new Set(outgoing.getHeaderNames());
    const say = (status: number, text: string) => {
      outgoing.writeHead(status, { "Content-Type": "text/plain" });
      outgoing.end(text);
    };
    const answer = async (): Promise<void> => {
      const target = targetOf(incoming.url ?? "/");
      if (target === undefined) return say(400, "bad request");
      const found = FORBIDDEN.has(incoming.method?.toUpperCase() ?? "")
        ? undefined
        : await handler(requestOf(incoming, target));
      if (found === undefined) return next ? next() : say(404, "not found");
      // It has no status, which HTTP/1.1 refuses and HTTP/2 would send as 200.
      if (found.type === "error") throw new TypeError("the handler answered Response.error()");
      const body = found.body ? Readable.fromWeb(found.body as never) : undefined;
      // `pipeline` closes the answer of a body that fails, so afterwards it looks as if the reader left.
      body?.once("error", () => {
        brokeOff = !gone();
      });
      try {
        // Several values of one header go out as several lines (Vary, Set-Cookie).
        outgoing.writeHead(found.status, [...sendable(found.headers, stream !== undefined)].flat());
        if (body) await pipeline(body, outgoing, { signal: left.signal });
        else outgoing.end();
      } finally {
        // `pipeline` does not close the body where the answer was closed before it.
        body?.destroy();
      }
    };
    answer().catch((error: unknown) => {
      // The reader had left before: nobody is there to answer, and it is no failure. What the error is
      // called does not say it: a handler gets a reset from a server of its own too.
      if (gone() && !brokeOff) return;
      console.error(`${incoming.method} ${JSON.stringify(incoming.url)}:`, error);
      try {
        if (outgoing.headersSent) return void outgoing.destroy();
        // Those of the answer that failed, which may be why it did.
        for (const name of outgoing.getHeaderNames())
          if (!given.has(name)) outgoing.removeHeader(name);
        say(500, "the server failed");
      } catch {
        // Not even that can be sent, as where the server's own code set a header that HTTP/2 refuses.
        outgoing.destroy();
      }
    });
  };
}
