/**
 * An engine whose frame's process ends (docs/plan.md D231): the frame is asked, and a new one opened. How the
 * frame is asked is in `../sandbox.test.ts`, a real one that dies in `tests/interrupt.spec.ts`.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Manifest, METHOD } from "../../protocol/index.ts";
import { type Server, serve } from "../../worker/index.ts";
import { pair } from "../channel.ts";
import { Engine } from "../engine.ts";
import type { Launcher } from "../sandbox.ts";
import { ANSWER_MS, ASK_MS, BUSY_MS } from "./alive.ts";

const uri = "playground:///p1/main.toy";
const file = (path: string) => ({
  path,
  hash: createHash("sha256").update(path).digest("hex"),
  bytes: 4,
  compressed: 4,
});
const variant = (entry: string) => ({
  runtime: "js" as const,
  entry,
  files: [file(entry)],
  policy: "wasm" as const,
});
const manifest: Manifest = {
  manifest: 1,
  id: "toy",
  name: "Toy",
  version: "1",
  aliases: [],
  extensions: [".toy"],
  grammar: { scopeName: "source.toy", path: "g.json" },
  workers: [
    { id: "server", serves: ["lsp", "outputs"], variants: [variant("a.js"), variant("b.js")] },
  ],
  outputs: [
    {
      id: "run",
      title: "Run",
      triggers: ["run"],
      timeoutMs: 600_000,
      kinds: ["text/plain"],
      session: true,
    },
  ],
  examples: [],
  license: "MIT",
};

/** A frame: whether its process ended, or at which question it does, how often it was asked, and whether the page closed it. */
interface Frame {
  dead: boolean;
  diesAt?: number;
  asked: number;
  closed: boolean;
}

/** An engine and the frames it opened; the program `loop` never ends, and any other prints itself. */
function engineIn(born: (frame: Frame) => void = () => {}) {
  const frames: Frame[] = [];
  const runs: string[] = [];
  const server = (): Server => ({
    name: "toy",
    produce: {
      run: async ({ document }) => {
        runs.push(document.text);
        if (document.text === "loop") await new Promise(() => {});
        return { status: "ok", items: [{ kind: "text/plain", data: document.text }] };
      },
    },
  });
  const launch = async (): Promise<Launcher> => {
    const frame: Frame = { dead: false, asked: 0, closed: false };
    frames.push(frame);
    born(frame);
    return {
      start: () => {
        const [host, worker] = pair();
        const reaches = (): boolean => !frame.dead && !frame.closed;
        serve(server(), {
          post: (m) => void (reaches() && worker.send(m)),
          listen: (h) => worker.subscribe((m) => void (reaches() && h(m))),
        });
        const ready = frame.dead ? new Promise<void>(() => {}) : Promise.resolve();
        return { channel: host, ready, onFailed: () => {}, refused: [], stop: () => {} };
      },
      alive: (ms) => {
        if (++frame.asked === frame.diesAt) frame.dead = true;
        if (!frame.dead) return Promise.resolve(true);
        return new Promise((resolve) => setTimeout(resolve, ms, false));
      },
      close: () => {
        frame.closed = true;
      },
    };
  };
  const engine = new Engine({
    manifest,
    base: new URL("https://packages.invalid/"),
    launch,
    fetch: async (url) => new Response(url.pathname.slice(1)),
    missing: () => [],
  });
  let version = 0;
  const run = (text: string, session?: string) => {
    const textDocument = { uri, version: ++version };
    if (version === 1)
      engine.sync(METHOD.didOpen, { textDocument: { ...textDocument, languageId: "toy", text } });
    else engine.sync(METHOD.didChange, { textDocument, contentChanges: [{ text }] });
    const ran = engine.produce({
      output: "run",
      textDocument: { uri },
      trigger: "run",
      ...(session === undefined ? {} : { session }),
    });
    ran.catch(() => {});
    return ran;
  };
  return { engine, frames, runs, run, frame: (i: number) => frames[i] as Frame };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const printed = (data: string) => ({ status: "ok", items: [{ kind: "text/plain", data }] });
let said: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  said = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  said.mockRestore();
});

it("asks a frame while a run is under way, and never while none is", async () => {
  const { engine, frames, frame, run } = engineIn();
  await engine.activate();
  await engine.initialize({ capabilities: {} });
  expect(await run("a")).toMatchObject(printed("a"));
  const idle = frame(0).asked;
  await pass(10 * ASK_MS);
  expect(frame(0).asked).toBe(idle);
  // One that computes for minutes in a frame that answers goes on.
  const long = run("loop");
  await pass(20 * ASK_MS);
  expect(frame(0).asked).toBeGreaterThanOrEqual(idle + 20);
  expect([engine.state.kind, frames.length]).toEqual(["ready", 1]);
  engine.close();
  await expect(long).rejects.toMatchObject({ code: "cancelled" });
  const over = frame(0).asked;
  await pass(10 * ASK_MS);
  expect(frame(0).asked).toBe(over);
});

it("ends the run whose frame goes, says why once, and runs the next in a new frame", async () => {
  const { engine, frames, frame, run, runs } = engineIn();
  await engine.activate();
  await engine.initialize({ capabilities: {} });
  const lost = run("loop");
  await pass(ASK_MS);
  frame(0).dead = true;
  await pass(ASK_MS + BUSY_MS);
  await expect(lost).rejects.toMatchObject({ code: "engine-restarted", output: "run" });
  // It may be what ended the process: it is not run again by itself.
  expect(runs).toEqual(["loop"]);
  expect(said.mock.calls).toEqual([[expect.stringMatching(/^the sandbox frame does not answer/)]]);
  expect(await run("next")).toMatchObject(printed("next"));
  expect(frames).toMatchObject([{ closed: true }, { closed: false }]);
  engine.close();
});

it("runs in a new frame what was pressed after the frame had gone", async () => {
  const { engine, frames, frame, run, runs } = engineIn();
  await engine.activate();
  await engine.initialize({ capabilities: {} });
  frame(0).dead = true;
  const ran = run("a");
  await pass(ANSWER_MS);
  expect(await ran).toMatchObject(printed("a"));
  expect([runs, frames.length]).toEqual([["a"], 2]);
  engine.close();
});

it("sends no new frame's workers a run that needs what the old ones remembered (D180)", async () => {
  const { engine, frames, frame, run, runs } = engineIn();
  await engine.activate();
  await engine.initialize({ capabilities: {} });
  expect(await run("a", "s")).toMatchObject(printed("a"));
  frame(0).dead = true;
  const session = run("b", "s");
  const action = engine.action({ output: "run", textDocument: { uri }, item: "i", action: "a" });
  action.catch(() => {});
  await pass(ANSWER_MS);
  await expect(session).rejects.toMatchObject({ code: "engine-restarted", output: "run" });
  await expect(action).rejects.toMatchObject({ code: "engine-restarted", output: "run" });
  // The next one is the page's own, with all the session needs.
  expect(await run("c", "s")).toMatchObject(printed("c"));
  expect([runs, frames.length]).toEqual([["a", "c"], 2]);
  engine.close();
});

it("sends a run to one new frame and no further: silent again, it ends the run, and three pause the restarts (D147)", async () => {
  // Each frame answers while its workers start, and says nothing after.
  const { engine, frames, run } = engineIn((frame) => {
    frame.diesAt = 3;
  });
  await engine.activate();
  await engine.initialize({ capabilities: {} });
  for (const opened of [3, 5, 6]) {
    const lost = run("a");
    await pass(ANSWER_MS + BUSY_MS);
    await expect(lost).rejects.toMatchObject({ code: "engine-restarted" });
    expect(frames).toHaveLength(opened);
  }
  expect(engine.state.kind).toBe("failed");
  engine.close();
});

it("keeps through a restart a frame that answers, and replaces one that does not", async () => {
  const { engine, frames, frame } = engineIn();
  await engine.activate();
  await engine.restart("asked");
  expect([engine.state.kind, frames.length]).toEqual(["ready", 1]);
  frame(0).dead = true;
  const restart = engine.restart("asked");
  await pass(ANSWER_MS);
  await restart;
  expect(engine.state.kind).toBe("ready");
  expect(frames).toMatchObject([{ closed: true }, { closed: false }]);
  engine.close();
});

it("fails a start whose frame goes, and starts the same variant in a new one at the next", async () => {
  const { engine, frames } = engineIn((frame) => {
    frame.dead = frames.length === 1;
  });
  const start = engine.activate();
  start.catch(() => {});
  // The files are fetched and hashed first, which takes no fake time.
  await vi.waitUntil(() => frames[0]?.asked === 1);
  await pass(BUSY_MS);
  await expect(start).rejects.toMatchObject({ code: "engine-restarted" });
  expect(engine.state.kind).toBe("failed");
  await engine.activate();
  expect(engine.state).toEqual({ kind: "ready", variant: 0 });
  expect(frames).toMatchObject([{ closed: true }, { closed: false }]);
  engine.close();
});
