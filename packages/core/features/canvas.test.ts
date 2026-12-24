/**
 * The `canvas` feature (docs/plan.md D203) on a connection whose engine the test answers for: which
 * item a program's request becomes, who has the canvas, and how a run ends for the view that shows it.
 * Who gets a canvas at all is in `kernel/canvas-host.test.ts`, the pictures in `tests/canvas.spec.ts`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Engine, EngineState } from "../../kernel/engine.ts";
import type { Serving } from "../../kernel/engine/rows.ts";
import { configure } from "../../kernel/config.ts";
import {
  CANVAS_KIND,
  type CanvasParams,
  type Item,
  type Manifest,
  METHOD,
} from "../../protocol/index.ts";
import { fakeLanguage, fakeRegistry } from "../kernel-fake.ts";
import { createModel } from "../model/model.ts";
import { canvas } from "./canvas.ts";
import { FEATURES } from "./table.ts";

const fakes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../kernel/registry.ts", () => ({
  registry: (_base: unknown, scope: string) => fakes.get(scope),
}));

const manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [{ id: "w", serves: ["outputs"], variants: [] }],
  outputs: [
    { id: "run", title: "Output", triggers: ["run"], kinds: ["text/plain"] },
    {
      id: "draw",
      title: "Picture",
      triggers: ["run"],
      kinds: [CANVAS_KIND],
    },
  ],
  examples: [],
  license: "MIT",
} as unknown as Manifest;

class Canvas {
  readonly width = 1;
  readonly height = 1;
}
vi.stubGlobal("OffscreenCanvas", Canvas);
const given = () => ({
  canvas: new Canvas() as unknown as OffscreenCanvas,
  last: new MessageChannel().port2,
});
const seen = { ratio: 2, scheme: "light", held: false } as const;
const wanted: CanvasParams = { request: "p1", width: 40, height: 30, alt: "A clock.", keys: true };

/** A model whose engine's one run the test answers. */
function drawing() {
  let next: typeof run | undefined;
  let run!: { during: readonly Serving[]; signal: AbortSignal; end(items?: Item[]): void };
  const engine = {
    state: { kind: "ready" } as EngineState,
    remoteWorkers: [],
    onState: () => () => {},
    download: { variant: 0, runtime: "wasm", bytes: 1 },
    downloadOf: () => ({ variant: 0, runtime: "wasm", bytes: 1 }),
    stuck: () => false,
    activate: async () => {},
    release: () => {},
    canvas: vi.fn((_request: unknown, _canvas: unknown, _over: (cut: boolean) => void) => true),
    negotiated: { host: [], worker: [] },
    channel: { send: () => {}, subscribe: () => {}, unsubscribe: () => {} },
  };
  const language = fakeLanguage({ manifest, engine: engine as unknown as Engine });
  const tell = vi.fn();
  Object.assign(engine, {
    tell,
    initialize: async () => ({ capabilities: {} }),
    call: (_row: unknown, _params: unknown, options: { during?: Serving[]; signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        const { signal } = options;
        signal.addEventListener("abort", () => reject(signal.reason));
        const end = (items: Item[] = []) => resolve({ status: "ok", items });
        next = { during: options.during ?? [], signal, end };
      }),
  });
  fakes.set(
    "canvas",
    fakeRegistry(async () => language),
  );
  const model = createModel({ language: "toy", code: "draw", scope: "canvas" });
  const api = model.use(canvas);
  return {
    model,
    api,
    engine,
    tell,
    end: (items?: Item[]) => run.end(items),
    /** The program's request, as the peer hands it on. */
    ask: (params = wanted) => {
      const { handler } = run.during.find(({ row }) => row === METHOD.canvas) as Serving;
      return handler(params as never, { signal: run.signal }) as Promise<unknown>;
    },
    say: (alt: string) => {
      const { handler } = run.during.find(({ row }) => row === METHOD.canvasState) as Serving;
      void handler({ request: "p1", alt, held: false } as never, { signal: run.signal });
    },
    /** The next run reached the engine. */
    begun: async () => {
      await vi.waitFor(() => expect(next).toBeDefined());
      run = next as typeof run;
      next = undefined;
    },
    item: () => model.output("draw").items[0],
  };
}

configure({ sandbox: { canvas: "on" } });
afterEach(() => vi.useRealTimers());

describe("the canvas feature (D203)", () => {
  it("is loaded for a package with an output that draws", () => {
    const when = FEATURES.find((row) => row.name === "canvas")?.when.manifest;
    const options = Object.freeze({ language: "toy" });
    expect(when?.(manifest, options)).toBe(true);
    expect(when?.({ ...manifest, outputs: manifest.outputs.slice(0, 1) }, options)).toBe(false);
  });

  it("makes the request an item of its run, whose one view gives the canvas", async () => {
    const { model, api, engine, tell, end, ask, say, begun, item } = drawing();
    const done = model.run("draw");
    await begun();
    const answer = ask();
    await expect(ask()).rejects.toThrow("one canvas");
    await vi.waitFor(() => expect(item()).toBeDefined());
    const shown = { width: 40, height: 30, alt: "A clock." };
    expect(item()?.data).toEqual(shown);
    expect(api.take("draw", "another")).toBeUndefined();
    const taken = api.take("draw", item()?.id);
    expect(taken?.asked).toEqual({ width: 40, height: 30, keys: true });
    expect(api.take("draw", item()?.id)).toBeUndefined();

    const picture = given();
    expect(taken?.give(picture, seen)).toBe(true);
    expect(engine.canvas).toHaveBeenCalledWith("p1", picture, expect.any(Function));
    expect(await answer).toEqual(seen);
    const events = [{ type: "view", ...seen, held: true }] as const;
    taken?.tell(events);
    expect(tell).toHaveBeenLastCalledWith(METHOD.canvasEvents, { request: "p1", events });

    // The newest words, in their own time.
    vi.useFakeTimers();
    say("One.");
    say("Two.");
    await vi.advanceTimersByTimeAsync(4900);
    expect(item()?.data).toEqual(shown);
    await vi.advanceTimersByTimeAsync(200);
    expect(item()?.data).toEqual({ ...shown, alt: "Two." });
    say("Three.");
    end();
    expect((await done).outputs["draw"]?.items).toEqual([
      { ...item(), data: { ...shown, alt: "Three." } },
    ]);
    expect(taken?.give(given(), seen)).toBe(false);
    model.dispose();
  });

  it("is over once the program is done with the canvas, and at once for one that got none", async () => {
    const { model, api, engine, tell, ask, begun, item } = drawing();
    const start = async () => {
      const done = model.run("draw");
      await begun();
      void ask().catch(() => {});
      await vi.waitFor(() => expect(item()).toBeDefined());
      const taken = api.take("draw", item()?.id);
      return { taken, done };
    };
    const first = await start();
    first.taken?.give(given(), seen);
    const told = vi.fn();
    first.taken?.onOver(() => told(first.taken?.over));
    // Its view is gone: the run stops.
    first.taken?.leave();
    expect((await first.done).outputs["draw"]?.status).toBe("cancelled");
    first.taken?.tell([{ type: "view", ...seen }]);
    expect(tell).not.toHaveBeenCalled();
    expect(told).not.toHaveBeenCalled();
    engine.canvas.mock.calls[0]?.[2](true);
    expect(told.mock.calls).toEqual([["cut"]]);
    const second = await start();
    second.taken?.leave();
    await second.done;
    expect(second.taken?.over).toBe("whole");
    model.dispose();
  });

  it("adds nothing to the page's result where its last words make the page reset (D229)", async () => {
    const { model, api, end, ask, say, begun, item } = drawing();
    const page: Item = { kind: "text/plain", data: "the page's" };
    model.seed({ snapshot: 1, output: "draw", language: "toy", status: "ok", items: [page] });
    await vi.waitFor(() => expect(item()).toEqual(page));
    const done = model.run("draw");
    await begun();
    void ask().catch(() => {});
    await vi.waitFor(() => expect(item()?.kind).toBe(CANVAS_KIND));
    api.take("draw", item()?.id)?.give(given(), seen);
    model.addEventListener("playground-items", ({ detail }) => {
      if (!detail.final && JSON.stringify(detail.items).includes("Bye.")) void model.reset();
    });
    say("Bye.");
    end([{ kind: "text/plain", data: "exit 0" }]);
    expect((await done).outputs["draw"]?.status).toBe("cancelled");
    expect(model.output("draw").items).toEqual([page]);
    model.dispose();
  });
});
