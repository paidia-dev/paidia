import { describe, expect, it, vi } from "vitest";
import { eventOf, inspect, isReaderPress, nameHost, PRESS_MS, startReader } from "./reader.ts";

// There is no document here: the browser specs (tests/reader-action.spec.ts) hold the forgeries
// against real events. These hold what needs none.
describe("the reader's event, outside a browser", () => {
  it("starts nothing without a document, and refuses every event", () => {
    startReader();
    expect(inspect(new Event("click"))).toBe("the reader's action is not started");
  });

  it("reads an event, or a framework's nativeEvent, and nothing else", () => {
    const event = new Event("click");
    expect(eventOf(event)).toBe(event);
    expect(eventOf({ nativeEvent: event })).toBe(event);
    expect(eventOf({ isTrusted: true, type: "click" })).toBeUndefined();
    expect(eventOf("reader")).toBeUndefined();
    expect(eventOf(null)).toBeUndefined();
    expect(
      eventOf({
        get nativeEvent(): never {
          throw new Error("hostile");
        },
      }),
    ).toBeUndefined();
  });

  it("keeps a naming element until it unregisters", () => {
    const off = nameHost({} as Element, "run.example.org");
    expect(typeof off).toBe("function");
    off();
  });

  it("allows an event 5 s", () => {
    expect(PRESS_MS).toBe(5000);
  });
});

describe("one kernel for a page (D135)", () => {
  it("marks the page with its copy, and a second copy does not start", async () => {
    const addEventListener = vi.fn();
    vi.stubGlobal("document", { addEventListener });
    const key = Symbol.for("paidia.kernel");

    // A start that fails leaves no marker, so the next call is not taken for a second copy.
    addEventListener.mockImplementationOnce(() => {
      throw new Error("no listener");
    });
    expect(() => startReader()).toThrow("no listener");
    expect(key in globalThis).toBe(false);
    addEventListener.mockClear();

    startReader();
    startReader();
    // One start's listeners, each once: a command is judged as it is dispatched too.
    expect(addEventListener.mock.calls.map(([type]) => type)).toEqual([
      "click",
      "keydown",
      "command",
    ]);

    const marker = Object.getOwnPropertyDescriptor(globalThis, key);
    expect(marker).toEqual({
      value: { version: "unbuilt", tree: "packages/" },
      writable: false,
      enumerable: false,
      configurable: false,
    });
    expect(Object.isFrozen(marker?.value)).toBe(true);

    vi.resetModules();
    const second = await import("./reader.ts");
    for (let call = 0; call < 2; call++)
      expect(() => second.startReader()).toThrow(
        expect.objectContaining({
          code: "two-copies",
          message: expect.stringMatching(
            /unbuilt from packages\/ runs on this page, and a second copy/,
          ),
        }),
      );
    // The second copy added none.
    expect(addEventListener).toHaveBeenCalledTimes(3);
    expect(second.inspect(new Event("click"))).toBe("the reader's action is not started");
  });
});

// After the test above, which started this module's reader on a stand-in document: the getters are
// Node's own. Node makes no trusted click, so the browser spec holds the real presses.
describe("the reader's press, without the use-once rule (D153)", () => {
  it("is what inspect takes for a press: nothing synthetic or forged", () => {
    vi.stubGlobal("document", { addEventListener: vi.fn() });
    startReader();
    const events: [string, unknown][] = [
      ["a synthetic click", new Event("click")],
      ["a synthetic command", new Event("command")],
      ["a plain object", { isTrusted: true, type: "click", timeStamp: performance.now() }],
      ["a forged nativeEvent", { nativeEvent: { isTrusted: true, type: "click" } }],
    ];
    for (const [name, event] of events) {
      expect([name, typeof inspect(event)]).toEqual([name, "string"]);
      expect([name, isReaderPress(event)]).toEqual([name, false]);
    }
  });
});
