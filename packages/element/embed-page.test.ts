import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTROLS } from "../core/controls/builtin.ts";
import { channel, PLACED, type PageCalls } from "./embed-page.ts";

afterEach(() => vi.restoreAllMocks());

/** A parent window that records what it is sent, and throws for `"null"` as the browsers do. */
function rig() {
  const warnings: string[] = [];
  vi.spyOn(console, "warn").mockImplementation((text: string) => warnings.push(text));
  const posted: [unknown, string][] = [];
  const parent = {
    postMessage(message: unknown, origin: string) {
      if (origin === "null") throw new SyntaxError(`${origin} is no origin`);
      posted.push([message, origin]);
    },
  } as Pick<Window, "postMessage">;
  const calls: PageCalls = {
    run: async () => ({ outputs: {} }),
    setCode: async () => {
      throw Object.assign(new Error('refused: loadText(text, { provenance: "page" })'), {
        code: "foreign-code",
      });
    },
    getCode: async () => "code",
  };
  return { warnings, posted, parent, ...channel(parent, calls, Promise.resolve()) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("says of every built-in control whether a stranger's address may place it (D101)", () => {
  const names = CONTROLS.map((row) => row.name);
  const exercise = ["check", "hint", "solution"];
  const others = ["reset", "undo-reset", "rerun-session", "reset-session", "share", "mark"];
  expect([...PLACED, ...exercise, ...others].sort()).toEqual(names.sort());
});

describe("the framed embed's page, toward its parent (D101)", () => {
  it("answers no opaque origin: one warning, nothing thrown, and a parent it can name still pinned", async () => {
    const { warnings, posted, parent, receive, tell } = rig();
    const from = (origin: string, id: number) =>
      receive({ source: parent as Window, origin, data: { type: "getCode", id } });
    from("null", 1);
    from("null", 2);
    tell("input", { value: "the reader's edit" });
    await settle();
    expect(posted).toEqual([]);
    expect(warnings).toEqual([
      expect.stringMatching(/^embed page: dropped a call from an opaque origin/),
    ]);
    // A parent the page can name is answered as before.
    from("https://a.example", 3);
    await settle();
    expect(posted).toEqual([[{ type: "result", id: 3, value: "code" }, "https://a.example"]]);
  });

  it("answers only its parent, at the first origin, and tells events there alone", async () => {
    const { warnings, posted, parent, receive, tell, answered } = rig();
    // What waits for the parent's first answer (the height) is told after it.
    void answered.then(() => tell("resize", { height: 90 }));
    // Before any call the page has no origin to tell.
    tell("input", { value: "early" });
    // Another window's message, and a message that is not a call, are not answered.
    receive({
      source: {} as Window,
      origin: "https://a.example",
      data: { type: "getCode", id: 1 },
    });
    receive({ source: parent as Window, origin: "https://a.example", data: { type: "nope" } });
    await settle();
    expect(posted).toEqual([]);
    expect(warnings).toHaveLength(1);
    // The first call pins its origin; a call from another one is dropped.
    receive({
      source: parent as Window,
      origin: "https://a.example",
      data: { type: "getCode", id: 2 },
    });
    receive({
      source: parent as Window,
      origin: "https://b.example",
      data: { type: "getCode", id: 3 },
    });
    receive({
      source: parent as Window,
      origin: "https://a.example",
      data: { type: "setCode", id: 4, code: "x" },
    });
    tell("input", { value: "late" });
    await settle();
    expect(posted).toEqual([
      [{ type: "event", id: 2, name: "input", detail: { value: "late" } }, "https://a.example"],
      [{ type: "result", id: 2, value: "code" }, "https://a.example"],
      // In words the framing page can act on: it has no `loadText()`.
      [
        {
          type: "error",
          id: 4,
          code: "foreign-code",
          message: "the reader has to press Run for this code: they have not run it yet",
        },
        "https://a.example",
      ],
      [{ type: "event", id: 3, name: "resize", detail: { height: 90 } }, "https://a.example"],
    ]);
    expect(warnings).toEqual([
      expect.any(String),
      "embed page: dropped a message from another origin than the parent's first",
    ]);
  });
});
