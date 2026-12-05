import { describe, expect, it } from "vitest";
import { eventOf, inspect, nameHost, PRESS_MS, startReader } from "./reader.ts";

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
