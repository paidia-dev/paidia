import { chmod, cp, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { echoDirectory } from "../build/fixtures.ts";
import type { RemoteOptions } from "../conformance/index.ts";
import { startTestServer, type TestServerOptions } from "./index.ts";

/** A request to `url` with these headers, as any client may send them: its status and headers. */
const ask = (url: string, headers: Record<string, string> = {}, method = "GET") =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
    (resolve, reject) => {
      const sent = request(url, { method, headers }, (answer) => {
        let body = "";
        answer.on("data", (chunk) => {
          body += String(chunk);
        });
        answer.on("end", () =>
          resolve({ status: answer.statusCode ?? 0, headers: answer.headers, body }),
        );
      });
      sent.on("error", reject);
      sent.end();
    },
  );

describe("startTestServer's options", () => {
  it("name a remote as the kit does: its URL and a ticket for each connection", () => {
    expectTypeOf<NonNullable<TestServerOptions["remote"]>>().toEqualTypeOf<
      Pick<RemoteOptions, "url" | "ticket">
    >();
  });
});

/** A site that holds a built playgrounds directory at each of `bases`. */
async function serving(...bases: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "test-server-"));
  for (const base of bases) await cp(await echoDirectory(), join(dir, base), { recursive: true });
  return dir;
}

describe("startTestServer's directory", () => {
  it("is the one with an index and headers, wherever the site holds it, also behind a link", async () => {
    const dir = await serving();
    await symlink(await echoDirectory(), join(dir, "paidia"));
    // A link back to the site ends the search, where it would go round for ever.
    await symlink(dir, join(dir, "again"));
    // What leads nowhere, or to itself, or may not be read, is passed over.
    await symlink("nowhere", join(dir, "lost"));
    await symlink("round", join(dir, "round"));
    await mkdir(join(dir, "closed"), { mode: 0 });
    const server = await startTestServer({ dir, mode: "site" });
    try {
      const index = JSON.parse(await readFile(join(dir, "paidia", "index.json"), "utf8"));
      const frame = await ask(`${server.url}/paidia/${index.frames.wasm}`);
      expect(frame.status).toBe(200);
      expect(frame.headers["content-security-policy"]).toMatch(/sandbox allow-scripts/);
    } finally {
      await server.close();
      await chmod(join(dir, "closed"), 0o755);
    }
  });

  it("must be there, and only one, or be named by base", async () => {
    await expect(startTestServer({ dir: await serving() })).rejects.toThrow(
      /holds no playgrounds directory/,
    );
    const two = await serving("a", "b/c");
    await expect(startTestServer({ dir: two })).rejects.toThrow(
      /say which as the base \(\/a\/, \/b\/c\/\)/,
    );
    await expect(startTestServer({ dir: two, base: "/d/" })).rejects.toThrow(/at the base \/d\//);
    await (await startTestServer({ dir: two, base: "/b/c/" })).close();
    await writeFile(join(two, "a", "headers.json"), "{}");
    await expect(startTestServer({ dir: two, base: "/a/" })).rejects.toThrow(/headers\.json/);
  });
});

describe("startTestServer's close", () => {
  it("ends at once, with the connections a browser still holds", async () => {
    const server = await startTestServer({ dir: await serving(".") });
    // As a browser opens one ahead: no request on it yet.
    const ahead = connect(Number(new URL(server.url).port), "127.0.0.1");
    await new Promise((resolve) => ahead.once("connect", resolve));
    const ended = new Promise((resolve) => ahead.once("close", resolve));
    ahead.on("error", () => {});
    await server.close();
    await ended;
  });
});

describe("startTestServer's remote", () => {
  it("gives a ticket only to a GET for its own host, from its own pages or none", async () => {
    const dir = await serving(".");
    const server = await startTestServer({
      dir,
      remote: { url: "ws://127.0.0.1:1/", ticket: () => Promise.resolve("a ticket") },
    });
    const ticket = `${server.url}/__ticket`;
    try {
      const own = await ask(ticket, { Origin: server.url });
      expect(own).toMatchObject({ status: 200, body: "a ticket" });
      expect(own.headers).toMatchObject({
        "cross-origin-resource-policy": "same-origin",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      });
      expect((await ask(ticket)).status).toBe(200);
      expect((await ask(`${server.url}/__remote`)).body).toBe(
        JSON.stringify({ url: "ws://127.0.0.1:1/", ticket: true }),
      );
      // Another site, a name rebound to loopback, another method: no ticket.
      expect((await ask(ticket, { Origin: "http://elsewhere.test" })).status).toBe(403);
      expect((await ask(ticket, { Host: `rebound.test:${new URL(server.url).port}` })).status).toBe(
        403,
      );
      expect((await ask(ticket, {}, "POST")).status).toBe(405);
      expect(server.requests()).toEqual([]);
    } finally {
      await server.close();
    }
  });
});
