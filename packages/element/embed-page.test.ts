import { afterEach, describe, expect, it, vi } from "vitest";
import { channel, type PageCalls } from "./embed-page.ts";

afterEach(() => vi.restoreAllMocks());

describe("the framed embed's page, toward its parent (D101)", () => {
  it("answers no opaque origin: one warning, nothing thrown, and a parent it can name still pinned", async () => {
    const warnings: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((text: string) => warnings.push(text));
    const posted: [unknown, string][] = [];
    // As the browsers do: `postMessage(message, "null")` throws a SyntaxError.
    const parent = {
      postMessage(message: unknown, origin: string) {
        if (origin === "null") throw new SyntaxError(`${origin} is no origin`);
        posted.push([message, origin]);
      },
    } as Pick<Window, "postMessage">;
    const calls: PageCalls = {
      run: async () => ({ outputs: {} }),
      setCode: async () => null,
      getCode: async () => "code",
    };
    const { receive, tell } = channel(parent, calls, Promise.resolve());
    for (const id of [1, 2])
      receive({ source: parent as Window, origin: "null", data: { type: "getCode", id } });
    tell("input", { value: "the reader's edit" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(posted).toEqual([]);
    expect(warnings).toEqual([
      expect.stringMatching(/^embed page: dropped a call from an opaque origin/),
    ]);
    // A parent the page can name is answered as before.
    receive({
      source: parent as Window,
      origin: "https://a.example",
      data: { type: "getCode", id: 3 },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(posted).toEqual([[{ type: "result", id: 3, value: "code" }, "https://a.example"]]);
  });
});
