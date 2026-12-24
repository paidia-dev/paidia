/**
 * Who has a canvas (docs/plan.md D203): the connections that hand one over, and how many pixels one
 * gets. What the reader sees and does is in `tests/canvas.spec.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeLanguage, fakeRegistry } from "../core/kernel-fake.ts";
import { MAX_CANVAS_PIXELS, type Manifest, METHOD } from "../protocol/index.ts";
import type { GivenCanvas } from "../sandbox/switch.ts";
import { ratioFor } from "./canvas-host.ts";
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
afterEach(() => vi.unstubAllGlobals());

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
});
