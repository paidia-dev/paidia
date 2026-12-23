import { mkdtemp } from "node:fs/promises";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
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

describe("startTestServer's close", () => {
  it("ends at once, with the connections a browser still holds", async () => {
    const server = await startTestServer({ dir: await mkdtemp(join(tmpdir(), "test-server-")) });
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
    const dir = await mkdtemp(join(tmpdir(), "test-server-"));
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
