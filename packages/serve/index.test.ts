import { EventEmitter, once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { connect as connectHttp2, createServer as createHttp2Server } from "node:http2";
import { type AddressInfo, connect } from "node:net";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { echoDirectory, HOST_READING } from "../build/fixtures.ts";
import { type Handler, serveDirectory, toNodeHandler } from "./index.ts";

const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  new Request(`http://localhost${path}`, { headers, method });

describe("serveDirectory", () => {
  it("serves a frame document with its own policy, framed by its site, whatever the site sends", async () => {
    const dir = await echoDirectory({ precompress: true });
    const handle = serveDirectory(dir, {
      base: "/paidia/",
      siteHeaders: () => ({
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        "X-Frame-Options": "DENY",
      }),
    });
    const index = (await (await handle(get("/paidia/index.json")))?.json()) as {
      frames: { eval: string };
    };
    const frame = await handle(get(`/paidia/${index.frames.eval}`));
    expect(frame?.status).toBe(200);
    const csp = frame?.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toMatch(/sandbox allow-scripts; frame-ancestors 'self'$/);
    expect(csp).not.toContain("'none'; frame-ancestors 'none'");
    expect(frame?.headers.get("Content-Type")).toContain("text/html");
    // Kept by default (D18); the site's own value stays.
    expect(frame?.headers.get("X-Frame-Options")).toBe("DENY");
    // Another spelling of the frame's path, which its rule would not match, is not answered.
    for (const alias of [
      `/paidia//${index.frames.eval}`,
      `/paidia/${index.frames.eval.replace("/", "//")}`,
      `/paidia/blobs%2f..%2f${index.frames.eval}`,
    ])
      expect(await handle(get(alias)), alias).toBeUndefined();
  });

  it("detaches X-Frame-Options from the frames when asked", async () => {
    const dir = await echoDirectory();
    const handle = serveDirectory(dir, {
      xFrameOptions: "detach",
      siteHeaders: () => ({ "X-Frame-Options": "DENY" }),
    });
    const index = (await (await handle(get("/index.json")))?.json()) as {
      frames: { wasm: string };
    };
    expect((await handle(get(`/${index.frames.wasm}`)))?.headers.has("X-Frame-Options")).toBe(
      false,
    );
    expect((await handle(get("/index.json")))?.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("answers nothing outside its base, outside the directory or for a missing file", async () => {
    const dir = await echoDirectory();
    const handle = serveDirectory(dir, { base: "/p/" });
    expect(await handle(get("/index.json"))).toBeUndefined();
    expect(await handle(get("/p/nope.json"))).toBeUndefined();
    expect(await handle(get("/p/../index.json"))).toBeUndefined();
    expect(await handle(get("/p/%2e%2e/%2e%2e/etc/passwd"))).toBeUndefined();
    expect(await handle(get("/p/index.json", {}, "POST"))).toBeUndefined();
    expect((await handle(get("/p/index.json", {}, "HEAD")))?.status).toBe(200);
  });

  it("serves a path without .html and redirects the .html request, as Cloudflare does", async () => {
    const dir = await echoDirectory();
    await writeFile(join(dir, "page.html"), "<p>x</p>");
    const none = serveDirectory(dir);
    expect(await none(get("/page"))).toBeUndefined();
    expect((await none(get("/page.html")))?.status).toBe(200);
    const cloudflare = serveDirectory(dir, { htmlHandling: "cloudflare" });
    expect(await (await cloudflare(get("/page")))?.text()).toBe("<p>x</p>");
    const redirect = await cloudflare(get("/page.html?q=1"));
    expect([redirect?.status, redirect?.headers.get("Location")]).toEqual([308, "/page?q=1"]);
    // A frame is matched by its rule at the path served, without .html.
    const index = (await (await cloudflare(get("/index.json")))?.json()) as {
      frames: { plain: string };
    };
    const bare = await cloudflare(get(`/${index.frames.plain.replace(/\.html$/, "")}`));
    expect(bare?.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self'");
  });

  it("serves the compressed sibling that a browser accepts", async () => {
    const handle = serveDirectory(await echoDirectory({ precompress: true }));
    for (const [accepted, encoding] of [
      ["", null],
      ["gzip, br", "br"],
      ["gzip, br;q=0", "gzip"],
      ["zstd", null],
    ] as const) {
      const sent = await handle(get("/index.json", { "Accept-Encoding": accepted }));
      expect(sent?.headers.get("Content-Encoding"), accepted).toBe(encoding);
      expect(sent?.headers.get("Vary")).toBe("Accept-Encoding");
      expect(sent?.headers.get("Content-Type")).toBe("application/json");
    }
    // `headers.json` records it: in a directory built without, a file of such a name is no copy.
    const plain = await echoDirectory();
    await writeFile(join(plain, "index.json.br"), "other");
    const sent = await serveDirectory(plain)(get("/index.json", { "Accept-Encoding": "br" }));
    expect(["Content-Encoding", "Vary"].map((name) => sent?.headers.get(name))).toEqual([
      null,
      null,
    ]);
  });

  it("answers 304 to a request that names the file's content, with its rules' headers", async () => {
    const dir = await echoDirectory();
    const handle = serveDirectory(dir);
    const tag = (await handle(get("/index.json")))?.headers.get("ETag") ?? "";
    expect(tag).toMatch(/^"[\w-]{22}"$/);
    for (const names of [tag, `"x", W/${tag}`, "*"]) {
      const answer = await handle(get("/index.json", { "If-None-Match": names }));
      expect([answer?.status, await answer?.text()], names).toEqual([304, ""]);
      expect(answer?.headers.get("ETag")).toBe(tag);
      expect(answer?.headers.get("Cache-Control")).toContain("must-revalidate");
    }
    // Another content of the same length and time, as two builds of the Nix store have.
    const file = join(dir, "index.json");
    const { atime, mtime } = await stat(file);
    await writeFile(file, (await readFile(file, "utf8")).replace("echo", "ecko"));
    await utimes(file, atime, mtime);
    expect((await handle(get("/index.json", { "If-None-Match": tag })))?.status).toBe(200);
  });

  it("works as a Node handler, and passes on what it does not answer", async () => {
    const dir = await echoDirectory();
    const server = createServer((request, response) =>
      toNodeHandler(serveDirectory(dir))(request, response, () => {
        response.writeHead(418);
        response.end("next");
      }),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const ok = await fetch(`${origin}/index.json`);
      expect(ok.status).toBe(200);
      expect(ok.headers.get("Cache-Control")).toContain("must-revalidate");
      expect(((await ok.json()) as { paidia: number }).paidia).toBe(2);
      expect((await fetch(`${origin}/missing`)).status).toBe(418);
    } finally {
      server.close();
    }
  });

  /** A server of the handler on loopback. */
  const listening = async (handler: Handler) => {
    const server = createServer((request, response) => toNodeHandler(handler)(request, response));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    onTestFinished(() => {
      server.close();
      server.closeAllConnections();
    });
    return (server.address() as AddressInfo).port;
  };
  /** What a server answers to raw bytes, up to its end or `atMost` bytes. */
  const raw = (port: number, text: string, atMost = Number.POSITIVE_INFINITY) =>
    new Promise<string>((done, failed) => {
      const socket = connect(port, "127.0.0.1", () => socket.write(text));
      let read = "";
      socket.on("data", (chunk) => {
        read += chunk.toString("latin1");
        if (read.length >= atMost) socket.destroy();
      });
      socket.on("close", () => done(read));
      socket.on("error", failed);
    });

  /** Asks a server of its own for a path over HTTP/1.1 or HTTP/2, on a connection that it can leave. */
  const asking = async (
    protocol: "1.1" | "2",
    path: string,
    handle: ReturnType<typeof toNodeHandler>,
  ) => {
    const respond = (request: unknown, response: unknown) =>
      handle(request as IncomingMessage, response as ServerResponse);
    const server = protocol === "2" ? createHttp2Server(respond) : createServer(respond);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    onTestFinished(() => void server.close());
    const { port } = server.address() as AddressInfo;
    if (protocol === "2") {
      const client = connectHttp2(`http://127.0.0.1:${port}`);
      onTestFinished(() => client.destroy());
      const asked = client.request({ ":path": path }).on("error", () => {});
      return { asked, leave: () => asked.close() };
    }
    const asked = connect(port, "127.0.0.1", () =>
      asked.write(`GET ${path} HTTP/1.1\r\nHost: x\r\n\r\n`),
    ).on("error", () => {});
    onTestFinished(() => void asked.destroy());
    return { asked, leave: () => asked.resetAndDestroy() };
  };

  it("outlives every request: 400 for what is no URL, and the host counts for nothing", async () => {
    const port = await listening(serveDirectory(await echoDirectory()));
    for (const [line, host, status] of [
      ["GET //", "x", 404],
      ["GET //x/index.json", "x", 404],
      ["GET nowhere", "x", 400],
      ["GET data:x", "x", 400],
      ["TRACE /index.json", "x", 404],
      ["GET /%zz", "x", 404],
      ["GET /index.json", "a b", 200],
      ["GET /index.json", "[", 200],
      ["GET http://other.example/index.json", "x", 200],
    ] as const) {
      const answer = await raw(
        port,
        `${line} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
      );
      expect(answer.split("\r\n")[0], `${line} (${host})`).toMatch(
        new RegExp(`^HTTP/1.1 ${status} `),
      );
    }
  });

  it("says nothing of a failure to the reader, and its cause on the standard error", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => said.mockRestore());
    // The second is what a handler gets from a server of its own that broke off: the reader is still there.
    for (const code of [undefined, "ECONNRESET"]) {
      const port = await listening(() =>
        Promise.reject(Object.assign(new Error("/secret/path"), { code })),
      );
      const answer = await fetch(`http://127.0.0.1:${port}/x`, {
        signal: AbortSignal.timeout(5000),
      });
      expect([answer.status, await answer.text()]).toEqual([500, "the server failed"]);
      expect(String(said.mock.lastCall)).toContain("/secret/path");
    }
    expect(said).toHaveBeenCalledTimes(2);
  });

  it.skipIf(process.platform !== "linux")(
    "closes a file whose reader left, before the answer too, and calls it no failure",
    async () => {
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      onTestFinished(() => said.mockRestore());
      const dir = await mkdtemp(join(tmpdir(), "large-"));
      await writeFile(join(dir, "large.bin"), Buffer.alloc(30_000_000));
      const open = async () => {
        const links = (await readdir("/proc/self/fd")).map((fd) =>
          readlink(`/proc/self/fd/${fd}`).catch(() => ""),
        );
        return (await Promise.all(links)).filter((path) => path.endsWith("large.bin")).length;
      };
      const serve = serveDirectory(dir);
      const port = await listening(serve);
      const request = "GET /large.bin HTTP/1.1\r\nHost: x\r\n\r\n";
      await Promise.all(Array.from({ length: 20 }, () => raw(port, request, 1)));
      await expect.poll(open).toBe(0);

      // Now the file is opened only once the reader has gone, over each protocol.
      for (const protocol of ["1.1", "2"] as const) {
        const seen = new EventEmitter();
        const [gone, answered] = [once(seen, "gone"), once(seen, "answered")];
        let leave = () => {};
        const handle = toNodeHandler(async (asked) => {
          leave();
          await gone;
          const answer = await serve(asked);
          seen.emit("answered", answer?.status);
          return answer;
        });
        ({ leave } = await asking(protocol, "/large.bin", (asked, response) => {
          response.once("close", () => seen.emit("gone"));
          handle(asked, response);
        }));
        expect(await answered, protocol).toEqual([200]);
        await expect.poll(open, { message: protocol }).toBe(0);
      }
      expect(said).not.toHaveBeenCalled();
    },
  );

  it("logs an answer that breaks off in the middle, and none that its reader left there", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => said.mockRestore());
    for (const protocol of ["1.1", "2"] as const) {
      for (const ends of ["the body", "the reader"]) {
        said.mockClear();
        let body: ReadableStreamDefaultController | undefined;
        const cancelled = new EventEmitter();
        const answer = new ReadableStream({
          start(controller) {
            body = controller;
            controller.enqueue(new Uint8Array(10));
          },
          cancel: () => void cancelled.emit("cancelled"),
        });
        const { asked, leave } = await asking(
          protocol,
          "/x",
          toNodeHandler(async () => new Response(answer)),
        );
        await once(asked, "data");
        const closed = new Promise((done) => asked.once("close", done));
        if (ends === "the body") {
          body?.error(new Error("the disk failed"));
          await closed;
          expect(said, protocol).toHaveBeenCalledOnce();
          expect(String(said.mock.lastCall)).toContain("the disk failed");
        } else {
          const left = once(cancelled, "cancelled");
          leave();
          await left;
          await new Promise(setImmediate);
          expect(said, protocol).not.toHaveBeenCalled();
        }
      }
    }
  });

  it("answers over HTTP/2 as over HTTP/1.1", async () => {
    const handle = toNodeHandler(serveDirectory(await echoDirectory(), { base: "/p/" }));
    const server = createHttp2Server((request, response) =>
      handle(request as never, response as never, () => {
        response.writeHead(418);
        response.end("next");
      }),
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const client = connectHttp2(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    onTestFinished(() => {
      client.destroy();
      server.close();
    });
    const answerTo = async (path: string) => {
      const [headers] = await once(client.request({ ":path": path }).resume(), "response");
      return [headers[":status"], headers["cache-control"]];
    };
    const cached = expect.stringContaining("must-revalidate");
    expect(await answerTo("/p/index.json")).toEqual([200, cached]);
    expect(await answerTo("/")).toEqual([418, undefined]);
  });

  it("answers over HTTP/2 without the headers of the connection an answer came from", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const upstream = createServer((_, response) => {
      response.writeHead(200, { Connection: "keep-alive, X-Hop", "X-Hop": "1", "X-Kept": "1" });
      response.end("theirs");
    });
    await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done));
    const from = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    const handle = toNodeHandler(async (request) => {
      const { pathname } = new URL(request.url);
      return pathname === "/none" ? Response.error() : fetch(from + pathname);
    });
    const server = createHttp2Server((request, response) => {
      // What the server's own code set before may be as wrong: that request fails, and no other.
      if (request.url === "/wrong") response.setHeader("Keep-Alive", "timeout=5");
      handle(request as never, response as never);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const client = connectHttp2(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    onTestFinished(() => {
      client.destroy();
      server.close();
      upstream.closeAllConnections();
      upstream.close();
    });
    const wrong = client.request({ ":path": "/wrong" }).on("error", () => {});
    await once(wrong.resume(), "close");
    const [headers] = await once(client.request({ ":path": "/" }).resume(), "response");
    expect(headers).toMatchObject({ ":status": 200, "x-kept": "1" });
    expect(Object.keys(headers)).not.toEqual(expect.arrayContaining(["keep-alive"]));
    expect(headers["x-hop"]).toBeUndefined();
    // An answer that is none has no status, which HTTP/1.1 refuses: here too it is a failure.
    const [none] = await once(client.request({ ":path": "/none" }).resume(), "response");
    expect(none[":status"]).toBe(500);
  });
});

describe("a directory's header rules", () => {
  it("sends only the file's type from a directory without headers.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bare-"));
    await writeFile(join(dir, "a.txt"), "a");
    const answer = await serveDirectory(dir)(get("/a.txt"));
    expect(answer?.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(answer?.headers.has("Cache-Control")).toBe(false);
  });

  it("does not begin with a directory whose headers.json holds a pattern hosts read apart", async () => {
    // A placeholder or a splat in the middle: only `_headers` reads them (D75, D142).
    const dir = await mkdtemp(join(tmpdir(), "rules-"));
    await writeFile(
      join(dir, "headers.json"),
      JSON.stringify({ headers: 1, rules: HOST_READING.rules, page: {} }),
    );
    const path = "/docs/en/guide";
    await mkdir(join(dir, dirname(path)), { recursive: true });
    await writeFile(join(dir, path), "x");
    expect(() => serveDirectory(dir)).toThrow(/headers\.json: rules\[0\]\.pattern/);
  });

  it("does not begin without the rules it cannot read, or without a directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "unread-"));
    // A directory in the file's place: no permission stops root from reading a file.
    await mkdir(join(dir, "headers.json"));
    expect(() => serveDirectory(dir)).toThrow(/EISDIR/);
    expect(() => serveDirectory(join(dir, "nowhere"))).toThrow(/nowhere is not a directory/);
  });
});
