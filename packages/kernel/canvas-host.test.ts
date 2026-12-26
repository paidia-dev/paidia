/**
 * Who has a canvas (docs/plan.md D203): the connections that hand one over, and how many pixels one
 * gets. What the reader sees and does is in `tests/canvas.spec.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeLanguage, fakeRegistry } from "../core/kernel-fake.ts";
import {
  type CanvasInput,
  is,
  MAX_CANVAS_PIXELS,
  type Manifest,
  METHOD,
} from "../protocol/index.ts";
import type { GivenCanvas } from "../sandbox/switch.ts";
import { ratioFor, whileFocused } from "./canvas-host.ts";
import { configure } from "./config.ts";
import { open } from "./connection.ts";
import type { Engine, EngineState } from "./engine.ts";

const engine = {
  state: { kind: "idle" } as EngineState,
  remoteWorkers: [] as string[],
  canvas: vi.fn(() => true),
  onState: () => () => {},
  serve: () => () => {},
  close: () => {},
  release: () => {},
};
vi.mock("./registry.ts", () => ({
  registry: () => {
    const manifest = { manifest: 1, id: "toy", name: "Toy", version: "1", aliases: [] };
    const lists = { extensions: [".toy"], outputs: [], examples: [] };
    const workers = [{ id: "w", serves: ["lsp", "outputs"], variants: [] }];
    const all = { ...manifest, ...lists, workers } as unknown as Manifest;
    const language = fakeLanguage({ manifest: all, engine: engine as unknown as Engine });
    return fakeRegistry(async () => language);
  },
}));

class Canvas {
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const connection = (options: { trust?: "foreign" } = {}) =>
  open("toy", { scope: "c", uri: () => "playground:///1/main.toy", ...options });

describe("a program's canvas (D203)", () => {
  it("is handed to a run by a connection of the site's own code in this browser, where the switch is on", async () => {
    vi.stubGlobal("OffscreenCanvas", Canvas);
    const none = async (options?: { trust: "foreign" }) => {
      const conn = await connection(options);
      expect(conn.canvas).toBeUndefined();
      const view = { ratio: 1, scheme: "light", held: false } as const;
      expect(() => conn.on(METHOD.canvas, () => view)).toThrow(/no program has a canvas/);
    };
    await none();
    configure({ sandbox: { canvas: "on" } });
    await none({ trust: "foreign" });
    engine.remoteWorkers = ["w"];
    await none();
    engine.remoteWorkers = [];

    const conn = await connection();
    const over = () => {};
    const { port2: last } = new MessageChannel();
    const give = (canvas: unknown, port: unknown = last) =>
      conn.canvas?.("p1", { canvas, last: port } as GivenCanvas, over);
    expect([give({ width: 1, height: 1 }), give(new Canvas(4097, 4096))]).toEqual([false, false]);
    expect(give(new Canvas(1, 1), {})).toBe(false);
    expect(engine.canvas).not.toHaveBeenCalled();
    const canvas = new Canvas(4096, 4096);
    expect(give(canvas)).toBe(true);
    expect(engine.canvas.mock.calls).toEqual([["p1", { canvas, last }, over]]);
    const { canvas: kept } = conn;
    conn.close();
    expect(kept?.("p1", { canvas, last } as unknown as GivenCanvas, over)).toBe(false);
  });

  it("has the screen's pixels, fewer where it is shown narrower, and never too many", () => {
    const size = { width: 400, height: 300 };
    expect([1, 2, 3].map((screen) => ratioFor(size, 800, screen))).toEqual([1, 2, 3]);
    expect([ratioFor(size, 200, 2), ratioFor(size, 0, 2)]).toEqual([1, 2]);
    expect(ratioFor(size, 800, 100)).toBe(4);
    const large = { width: 4000, height: 4000 };
    expect((ratioFor(large, 4000, 3) * 4000) ** 2).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
  });

  it("hears the press that gives it the focus, also where the page learns of the focus later, and nothing without it", () => {
    vi.useFakeTimers();
    let picture = 16;
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, picture));
    const at = (buttons: number): CanvasInput => ({ type: "pointer", x: 1, y: 1, buttons });
    const key = (down: boolean): CanvasInput => {
      const held = { repeat: false, shift: false, ctrl: false, alt: false, meta: false };
      return { type: "key", key: "a", code: "KeyA", down, ...held };
    };
    let focused = false;
    let heard: CanvasInput[] = [];
    const taken = () => {
      const all = heard;
      heard = [];
      return all;
    };
    const input = whileFocused(
      () => focused,
      (events) => {
        expect(is(METHOD.canvasEvents.params, { request: 1, events })).toBe(true);
        heard.push(...events);
      },
    );
    // Without the focus only what comes up counts, at once.
    input.say([key(true), key(false)]);
    expect(taken()).toEqual([key(false)]);
    // A press waits, and what follows it with it, in its order.
    input.say([at(1)]);
    input.say([key(true)]);
    vi.advanceTimersByTime(1000);
    input.say([at(0)]);
    expect(taken()).toEqual([]);
    focused = true;
    vi.advanceTimersByTime(20);
    expect(taken()).toEqual([at(1), key(true), at(0)]);
    input.say([at(1)]);
    expect(taken()).toEqual([at(1)]);
    // What waited comes in messages that the protocol takes, whole and in order.
    const drag = [at(1), ...Array.from({ length: 100 }, (_, x) => ({ ...at(1), x })), at(0)];
    focused = false;
    for (const event of drag) input.say([event]);
    focused = true;
    vi.advanceTimersByTime(20);
    expect(taken()).toEqual(drag);
    // A page that drew nothing for longer than a press waits drops it, though the focus is there by then.
    focused = false;
    picture = 600_000;
    input.say([at(1), at(0)]);
    focused = true;
    vi.advanceTimersByTime(picture);
    expect(taken()).toEqual([at(0)]);
    picture = 16;
    // The focus never comes: the press is dropped, and what is down comes up. So it is after too many events.
    focused = false;
    for (const more of [0, 300]) {
      input.say([at(1), at(0), ...Array.from({ length: more }, () => at(1))]);
      vi.advanceTimersByTime(more > 0 ? 20 : 2100);
      expect(taken()).toEqual([at(0)]);
    }
    input.say([at(1), ...Array.from({ length: 100 }, () => at(0))]);
    vi.advanceTimersByTime(2100);
    expect(taken()).toHaveLength(100);
    input.say([at(1), at(0)]);
    input.stop();
    focused = true;
    vi.advanceTimersByTime(2100);
    expect(taken()).toEqual([]);
  });
});
