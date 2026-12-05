import { afterEach, describe, expect, it, vi } from "vitest";
import { Admission } from "./admit.ts";
import { initializeOver, NODE_ENTRY, pair, readerToken } from "./node.ts";

afterEach(() => vi.unstubAllGlobals());

describe("the kernel's Node entry (D111)", () => {
  it("mints a reader token under Node, and refuses one where a document exists", () => {
    expect(new Admission().reader(readerToken())).toBe(true);
    vi.stubGlobal("document", {});
    expect(() => readerToken()).toThrow(/tests under Node/);
  });

  it("marks itself, for the build check that keeps it out of a browser chunk", () => {
    expect(NODE_ENTRY).toBe("paidia-kernel-node-entry");
  });

  it("initializes a server on a channel: initialize, then initialized, and the client as the link", async () => {
    const [page, server] = pair();
    const seen: string[] = [];
    server.subscribe((text) => {
      const m = JSON.parse(text) as { id?: number; method: string };
      seen.push(m.method);
      if (m.method === "initialize")
        server.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { capabilities: {} } }));
    });
    const { result, link } = await initializeOver(page)({ processId: null }, 1000);
    expect(result).toEqual({ capabilities: {} });
    expect(seen).toEqual(["initialize", "initialized"]);
    link.close();
  });
});
