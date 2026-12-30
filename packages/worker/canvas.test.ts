// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A run's canvas (`ctx.canvas`, D203) under a host the test speaks for. What a browser shows of it is in
 * `tests/canvas.spec.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CanvasEvent,
  type CanvasInput,
  KINDS,
  MAX_CANVAS_PIXELS,
  PAGE_KINDS,
} from "../protocol/index.ts";
import { type Canvas, type ProduceContext, type Produced, serve } from "./index.ts";

class Surface {
  width: number;
  height: number;
  readonly drawn: unknown[] = [];
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext(kind = "2d", settings?: object) {
    if (kind !== "2d") return { settings, getCurrentTexture: () => {} };
    const call =
      (name: string) =>
      (...given: unknown[]) =>
        void this.drawn.push([name, ...given.map((g) => (g instanceof Surface ? "kept" : g))]);
    return { setTransform: call("setTransform"), drawImage: call("drawImage") };
  }
  transferToImageBitmap = () => ({ width: this.width, height: this.height, drawn: this.drawn });
  convertToBlob = async () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])]);
}

const uri = "playground:///a.toy";
/** What asks for a picture of the screen. */
let frames: (() => void)[] = [];
const asked = { width: 200, height: 100, alt: "A clock" };

/** A worker whose run is `program`, and its host: with a canvas for it, or none. */
async function rig(
  program: (canvas: Canvas | undefined, ctx: ProduceContext) => unknown,
  { live = true, kinds = PAGE_KINDS as readonly string[], options = asked } = {},
) {
  type Said = { id?: unknown; method?: string; params?: object; result?: object; error?: object };
  const out: Said[] = [];
  /** What it said and which pictures it handed over, in their order. */
  const order: unknown[] = [];
  const pictures: ReturnType<Surface["transferToImageBitmap"]>[] = [];
  let receive: (text: string) => void = () => {};
  const surface = new Surface(1, 1);
  if (live) {
    const picture = (id: number, given: ReturnType<Surface["transferToImageBitmap"]>) => {
      pictures.push(given);
      order.push(["picture", id, given.width, given.height]);
    };
    vi.stubGlobal("playground", { canvas: async () => surface, picture });
  }
  serve(
    {
      name: "toy",
      produce: { run: async (ctx) => (await program(await ctx.canvas(options), ctx)) as Produced },
    },
    {
      post: (m) => {
        const said = JSON.parse(m) as Said;
        out.push(said);
        if (said.id === 2) order.push("answer");
      },
      listen: (h) => {
        receive = h;
      },
    },
  );
  const tick = () => vi.advanceTimersByTimeAsync(0);
  const send = async (message: object) => {
    receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
    await tick();
  };
  const playground = { version: 1, kinds, features: live ? ["canvas"] : [] };
  const params = { capabilities: { experimental: { playground } } };
  await send({ id: 1, method: "initialize", params });
  const textDocument = { uri, languageId: "toy", version: 1, text: "" };
  await send({ method: "textDocument/didOpen", params: { textDocument } });
  await send({
    id: 2,
    method: "playground/produce",
    params: { output: "run", textDocument: { uri }, trigger: "run" },
  });
  const of = (method: string) => out.filter((m) => m.method === method).map((m) => m.params);
  return {
    surface,
    order,
    pictures,
    send,
    of,
    /** Answers the request for the canvas. */
    gives: (view: object = {}) =>
      send({ id: "canvas-1", result: { ratio: 1, scheme: "light", held: false, ...view } }),
    tells: (...events: CanvasEvent[]) =>
      send({ method: "playground/canvasEvents", params: { request: 2, events } }),
    states: () => of("playground/canvasState").map((s) => (s as { held: boolean }).held),
    items: () => of("playground/items").flatMap((p) => (p as { items: object[] }).items),
    /** The next pictures of the screen, each after `ms`. */
    async paint(count = 1, ms = 16) {
      for (let i = 0; i < count; i++) {
        await vi.advanceTimersByTimeAsync(ms);
        for (const frame of frames.splice(0)) frame();
        await tick();
      }
    },
    answer: () => {
      const { result, error } = out.find((m) => m.id === 2) ?? {};
      return result ?? error;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (then: () => void) => frames.push(then));
  vi.stubGlobal("OffscreenCanvas", Surface);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const view = (over: object = {}): CanvasEvent => ({
  type: "view",
  ratio: 1,
  scheme: "light",
  held: false,
  ...over,
});

describe("a canvas the page gives (D203)", () => {
  it("is drawn picture after picture, in the program's own time, which stands still while the page wants none", async () => {
    const times: number[] = [];
    const run = await rig(async (canvas) => {
      await canvas?.animate((time) => times.push(Math.round(time)) < 9);
      return "ok";
    });
    expect(run.of("playground/canvas")).toEqual([{ request: 2, ...asked }]);
    await run.gives({ ratio: 2 });
    expect([run.surface.width, run.surface.height]).toEqual([400, 200]);
    await run.paint(2, 20);
    expect(times).toEqual([0, 20, 40]);
    // It says that it draws a few times a second, not with each picture.
    expect(run.states()).toEqual([false]);

    // Paused while it waits, also where no picture of the screen comes any more.
    await run.tells(view({ ratio: 2, held: true }));
    expect(run.states()).toEqual([false, true]);
    await run.paint(3, 1000);
    expect(times).toHaveLength(3);
    // The page wants it sharper: one more picture, at the same time, on the last one.
    await run.tells(view({ ratio: 3, held: true }));
    expect(times).toEqual([0, 20, 40, 40]);
    expect(run.surface.width).toBe(600);
    await run.paint(3, 1000);
    expect(times).toHaveLength(4);
    expect(run.states()).toEqual([false, true]);

    await run.tells(view({ ratio: 3 }));
    await run.paint(4, 20);
    // The rest until it says that it is done; then its last picture goes out, and the answer after it.
    expect(times).toEqual([0, 20, 40, 40, 40, 60, 80, 100, 120]);
    expect(run.answer()).toEqual({ status: "ok" });
    expect(run.order).toEqual([["picture", 2, 600, 300], "answer"]);
    const [first] = run.of("playground/canvasState");
    expect(first).toEqual({ request: 2, alt: "A clock", held: false });
  });

  it("says that it draws while it waits for a picture that is late, and not once it computes", async () => {
    const run = await rig(async (canvas) => {
      await canvas?.frame();
      await canvas?.frame();
      await new Promise(() => {});
    });
    await run.gives();
    // A busy browser gives none for three seconds, longer than a run's limit may be.
    await vi.advanceTimersByTimeAsync(3000);
    expect(run.states().length).toBeGreaterThan(10);
    await run.tells(view({ held: true }));
    const held = run.states();
    expect(held.at(-1)).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(run.states()).toEqual(held);

    await run.tells(view());
    await run.paint();
    const drawn = run.states().length;
    await vi.advanceTimersByTimeAsync(3000);
    expect(run.states()).toHaveLength(drawn);
  });

  it("draws its first picture also when it is paused from the start, and stops with the run", async () => {
    const times: number[] = [];
    const run = await rig(async (canvas) => {
      await canvas?.animate((time) => times.push(time));
      return "ok";
    });
    await run.gives({ held: true });
    await run.paint(3, 1000);
    expect([times, run.states()]).toEqual([[0], [true]]);
    await run.send({ method: "$/cancelRequest", params: { id: 2 } });
    expect(run.answer()).toMatchObject({ code: -32800 });
    expect(run.order).toEqual([["picture", 2, 200, 100], "answer"]);
    await run.tells(view());
    await run.paint(2);
    expect(times).toEqual([0]);
  });

  it("keeps the picture of WebGL, and copies each of WebGPU in the turn that drew it", async () => {
    /** A program that draws `drawn` pictures in a loop of its own, 16 ms apart, and is stopped after 64 ms. */
    const stopped = async (kind: string, drawn: number) => {
      let settings: unknown;
      const run = await rig(async (canvas, ctx) => {
        const surface = canvas?.surface as unknown as Surface;
        const context = surface.getContext(kind, { alpha: false });
        settings = (context as { settings?: unknown }).settings;
        for (let i = 0; i < drawn; i++) {
          (context as { getCurrentTexture?(): void }).getCurrentTexture?.();
          await new Promise((resolve) => setTimeout(resolve, 16));
        }
        await new Promise((_, reject) => ctx.signal.addEventListener("abort", reject));
      });
      await run.gives();
      await vi.advanceTimersByTimeAsync(64);
      await run.send({ method: "$/cancelRequest", params: { id: 2 } });
      return { settings, copies: run.pictures.map(({ drawn }) => drawn.length) };
    };
    const keeps = { alpha: false, preserveDrawingBuffer: true };
    expect(await stopped("webgl2", 2)).toEqual({ settings: keeps, copies: [1] });
    expect(await stopped("webgpu", 2)).toEqual({ settings: { alpha: false }, copies: [2] });
    // WebGPU that drew nothing has no picture: at the end its canvas could be read as an empty one.
    expect(await stopped("webgpu", 0)).toEqual({ settings: { alpha: false }, copies: [] });
  });

  it("hands over no more pixels than a canvas may have, whatever size the program gave its own", async () => {
    const run = await rig(async (canvas) => {
      const surface = canvas?.surface as OffscreenCanvas;
      surface.width = 5000;
      surface.height = 4000;
    });
    await run.gives();
    const [picture] = run.pictures;
    expect(run.order).toEqual([["picture", 2, 4579, 3663], "answer"]);
    expect(picture?.drawn).toEqual([["drawImage", "kept", 0, 0, 4579, 3663]]);
    expect(4579 * 3663).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
  });

  it("hears the reader, says new words, and ends the run with what a listener throws", async () => {
    const heard: CanvasInput[] = [];
    const run = await rig(async (canvas) => {
      canvas?.listen((event) => {
        heard.push(event);
        if (event.type === "pointer") canvas.describe(`At ${event.x}`);
        else throw new Error("no such key");
      });
      expect(() => canvas?.describe("")).toThrow(/^canvas: alt/);
      await canvas?.animate(() => {});
      return "ok";
    });
    const pointer = { type: "pointer", x: 3, y: 4, buttons: 0 } as const;
    const mods = { shift: false, ctrl: false, alt: false, meta: false };
    const key = {
      type: "key",
      key: "a",
      code: "KeyA",
      down: true,
      repeat: false,
      ...mods,
    } as const;
    await run.gives();
    await run.tells(pointer, { ...pointer, x: 5 });
    await vi.advanceTimersByTimeAsync(250);
    expect(run.of("playground/canvasState").at(-1)).toMatchObject({ alt: "At 5" });
    await run.tells(key);
    expect(heard).toEqual([pointer, { ...pointer, x: 5 }, key]);
    expect(run.answer()).toMatchObject({ message: "no such key" });
  });

  it("is one for a run, of a size and with words that fit", async () => {
    const program = async (_: Canvas | undefined, ctx: ProduceContext) => {
      await ctx.canvas(asked);
      return "ok";
    };
    const second = await rig(program);
    await second.gives();
    expect(second.answer()).toMatchObject({ message: "canvas: a run has one" });
    for (const wrong of [{ alt: "" }, { width: 4001 }, { height: 0.5 }]) {
      const run = await rig(() => "ok", { options: { ...asked, ...wrong } });
      expect(run.of("playground/canvas")).toEqual([]);
      expect(run.answer()).toMatchObject({
        message: expect.stringMatching(`^canvas: ${Object.keys(wrong)[0]}: `),
      });
    }
  });
});

describe("a canvas where the page gives none (D203)", () => {
  it("is the worker's own, and its first picture an image", async () => {
    const times: number[] = [];
    const run = await rig(
      async (canvas) => {
        expect(canvas?.live).toBe(false);
        await canvas?.animate((time) => times.push(time));
        return "ok";
      },
      { live: false },
    );
    expect(times).toEqual([0]);
    expect(run.items()).toEqual([
      { kind: "image/png", data: { base64: "iVBORw0KGgo=", ...asked } },
    ]);
    expect(run.answer()).toEqual({ status: "ok" });
    // An older host gets the words.
    const old = await rig(() => "ok", { live: false, kinds: ["text/plain"] });
    expect(old.items()).toEqual([{ kind: "text/plain", data: "A clock" }]);
    // WebGL that lost the graphics card leaves no picture: the words, and what the run itself says.
    vi.stubGlobal(
      "OffscreenCanvas",
      class extends Surface {
        override convertToBlob = () =>
          Promise.reject(
            new DOMException("Readback of the source image has failed", "EncodingError"),
          );
      },
    );
    const lost = await rig(() => "ok", { live: false });
    expect(lost.items()).toEqual([{ kind: "text/plain", data: "A clock" }]);
    expect(lost.answer()).toEqual({ status: "ok" });
  });

  it("is its words where nothing draws", async () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    const run = await rig((canvas) => (canvas === undefined ? "ok" : "error"), { live: false });
    const [kind] = Object.keys(KINDS).filter((k) => k.includes("canvas"));
    expect(run.items()).toEqual([{ kind, data: asked }]);
    expect(run.answer()).toEqual({ status: "ok" });
  });
});
