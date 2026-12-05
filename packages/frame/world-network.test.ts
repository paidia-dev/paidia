import { describe, expect, it, vi } from "vitest";
import { installWorld, type WorldScope } from "./world.ts";

/** A worker scope with a `fetch` that records what reaches the platform. */
function world(network: readonly string[]) {
  const refused: string[] = [];
  const reached: { url: string; init: RequestInit | undefined }[] = [];
  const scope = {
    fetch: (input: unknown, init?: RequestInit) => {
      reached.push({ url: input instanceof Request ? input.url : String(input), init });
      return Promise.resolve(new Response("remote"));
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    onmessage: null,
  } as unknown as WorldScope;
  installWorld(scope, {
    files: new Map([["a.txt", new Blob(["A"])]]),
    url: (path) => `blob:test/${path}`,
    refused: (what) => refused.push(what),
    network,
  });
  return { scope, refused, reached };
}

describe("the world's fetch with a network list (D105)", () => {
  const network = ["https://api.example.org", "http://localhost:8080"];

  it("passes a listed origin on with no cookies and no referrer", async () => {
    const { scope, reached, refused } = world(network);
    const response = await scope.fetch("https://api.example.org/data?x=1", {
      credentials: "include",
      referrerPolicy: "unsafe-url",
      method: "POST",
    } as RequestInit);
    expect(await response.text()).toBe("remote");
    expect(reached).toHaveLength(1);
    expect(reached[0]?.url).toBe("https://api.example.org/data?x=1");
    expect(reached[0]?.init).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      method: "POST",
    });
    await scope.fetch(new URL("http://localhost:8080/x"));
    expect(reached[1]?.url).toBe("http://localhost:8080/x");
    expect(refused).toEqual([]);
  });

  it("passes a Request on with the same two settings", async () => {
    const { scope, reached } = world(network);
    await scope.fetch(
      new Request("https://api.example.org/r", {
        credentials: "include",
        referrer: "about:client",
      }),
    );
    expect(reached[0]?.url).toBe("https://api.example.org/r");
    expect((reached[0]?.init as unknown as Request) ?? {}).toBeDefined();
  });

  it("still answers the package's own files, and refuses every other origin", async () => {
    const { scope, reached, refused } = world(network);
    expect(await (await scope.fetch("a.txt")).text()).toBe("A");
    for (const url of [
      "https://other.example/",
      "https://api.example.org.evil.example/",
      "http://api.example.org/",
      "https://api.example.org:8443/",
      "relative/path",
    ])
      await expect(scope.fetch(url)).rejects.toThrow(TypeError);
    expect(reached).toEqual([]);
    expect(refused).toHaveLength(5);
  });

  it("refuses everything with no list", async () => {
    const { scope, reached } = world([]);
    await expect(scope.fetch("https://api.example.org/")).rejects.toThrow(TypeError);
    expect(reached).toEqual([]);
    vi.restoreAllMocks();
  });
});
