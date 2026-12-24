// SPDX-License-Identifier: MIT OR Apache-2.0
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "./page.ts";

class Canvas {}
afterEach(() => vi.unstubAllGlobals());

describe("what the page reads of the canvas's frame (D203)", () => {
  it("is a canvas, what the reader did on it, or that they left: nothing else is one, in its place or beside it", () => {
    vi.stubGlobal("OffscreenCanvas", Canvas);
    const frame = page().canvas;
    const canvas = new Canvas();
    const { port2: last } = new MessageChannel();
    const pointer = { type: "pointer", x: 1, y: 2, buttons: 0 };
    const kept = [
      { type: "canvas", canvas, last },
      { type: "input", events: [pointer] },
      { type: "leave" },
    ];
    expect(kept.map((said) => frame?.read(said))).toEqual(kept);
    const dropped = [
      null,
      "canvas",
      { type: "canvas" },
      { type: "canvas", canvas },
      { type: "canvas", canvas, last: {} },
      { type: "canvas", canvas: { width: 1, height: 1 }, last },
      { type: "canvas", canvas: new ArrayBuffer(8), last },
      { type: "canvas", canvas, last, pixels: [1] },
      { type: "input", events: Array(65).fill(pointer) },
      { type: "input", events: [{ ...pointer, text: "clipboard" }] },
      { type: "input", events: [{ type: "paste", text: "a" }] },
      { type: "leave", to: "https://site.example" },
    ];
    for (const said of dropped) expect([said, frame?.read(said)]).toEqual([said, undefined]);
  });
});
