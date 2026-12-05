import { describe, expect, it } from "vitest";
import { serve } from "./frame.ts";

/** A window as `serve` sees it: an origin, a parent, and what it was told. */
function fakeWindow(origin: string, ownParent: boolean, policy = "default-src 'none'") {
  const told: unknown[] = [];
  const parent = { postMessage: (m: unknown) => told.push(m) };
  const document = { querySelector: () => ({ getAttribute: () => policy }) };
  const self: Record<string, unknown> = { origin, addEventListener: () => {}, document };
  self["parent"] = ownParent ? self : parent;
  return { window: self as unknown as Window, told };
}

describe("the frame", () => {
  it("listens only when sandboxed (an opaque origin) and inside a page", () => {
    const sandboxed = fakeWindow("null", false);
    serve(sandboxed.window);
    expect(sandboxed.told).toEqual([
      { type: "listening", protocol: 1, policy: "default-src 'none'" },
    ]);

    for (const [origin, ownParent] of [
      ["http://127.0.0.1:4310", false],
      ["null", true],
    ] as const) {
      const w = fakeWindow(origin, ownParent);
      serve(w.window);
      expect(w.told).toEqual([]);
    }
  });
});
