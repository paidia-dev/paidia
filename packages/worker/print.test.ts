// SPDX-License-Identifier: MIT OR Apache-2.0
import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorCodes, type Item, METHOD } from "../protocol/index.ts";
import { type ProduceContext, type Produced, serve } from "./index.ts";

const uri = "playground:///a.toy";
const OPEN = [
  {
    id: 1,
    method: "initialize",
    params: { capabilities: { experimental: { playground: { version: 1, features: ["input"] } } } },
  },
  {
    method: "textDocument/didOpen",
    params: { textDocument: { uri, languageId: "toy", version: 1, text: "" } },
  },
  {
    id: 2,
    method: "playground/produce",
    params: { output: "run", textDocument: { uri }, trigger: "run" },
  },
].map((message) => JSON.stringify({ jsonrpc: "2.0", ...message }));

type Message = { id?: number | string; method?: string; [key: string]: unknown };
/** What one message says, in short: the texts of its items by stream, that a run begins, or its method or answer. */
const said = (m: Message): string => {
  const { items } = (m["params"] ?? {}) as {
    items?: { data: { stream: string; text: string } }[];
  };
  if (items?.length === 0) return "begins";
  if (items) return items.map(({ data }) => `${data.stream}:${data.text}`).join("|");
  const { code } = (m["error"] ?? {}) as { code?: number };
  if (code === ErrorCodes.OutputTooLong) return "too long";
  return m.method ?? (code === undefined ? "answer" : "error");
};

/** Whether a message is the run's, not the answer to `initialize`. */
const ofRun = (m: Message) => m.id !== 1;

/** A run of `program` on an endpoint of the test, and what it says. */
function running(program: (ctx: ProduceContext) => Promise<Produced>) {
  const out: string[] = [];
  let receive: (text: string) => void = () => {};
  serve(
    { name: "toy", produce: { run: program } },
    {
      post: (text) => {
        const message = JSON.parse(text) as Message;
        if (ofRun(message) && said(message) !== "begins") out.push(said(message));
      },
      listen: (handler) => {
        receive = handler;
      },
    },
  );
  const send = (message: object) => receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
  for (const text of OPEN) receive(text);
  return { said: () => [...out], send };
}

describe("print", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  /** Uses up the writes a run sends at once. */
  const many = ({ print }: ProduceContext) => {
    for (let i = 0; i < 500; i++) print("stdout", ".");
  };

  it("sends each write at once while they are few, then one message each 40 ms", async () => {
    let print: ProduceContext["print"] = () => true;
    const run = running((ctx) => {
      many(ctx);
      print = ctx.print;
      return new Promise(() => {});
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.said()).toEqual(Array(500).fill("stdout:."));
    print("stdout", "a");
    print("stderr", "b");
    print("stderr", "c");
    print("stdout", "d");
    expect(run.said()).toHaveLength(500);
    await vi.advanceTimersByTimeAsync(41);
    // In the order written, and joined where the stream stays the same.
    expect(run.said().slice(500)).toEqual(["stdout:a|stderr:bc|stdout:d"]);
    // A program that rests has its quick writes back, and no more than those however long it rests.
    await vi.advanceTimersByTimeAsync(1000 * 40);
    for (let i = 0; i < 502; i++) print("stdout", "e");
    expect(run.said().slice(501)).toEqual(Array(500).fill("stdout:e"));
  });

  it("sends at the next write once 40 ms have passed, though the program never yields", async () => {
    const run = running((ctx) => {
      many(ctx);
      const start = performance.now();
      ctx.print("stdout", "a");
      // The clock goes on while the program computes, and no timer runs.
      const clock = vi.spyOn(performance, "now").mockReturnValue(start + 39);
      ctx.print("stdout", "b");
      clock.mockReturnValue(start + 40);
      ctx.print("stdout", "c");
      ctx.print("stdout", "d");
      clock.mockRestore();
      return new Promise(() => {});
    });
    expect(run.said().slice(500)).toEqual(["stdout:abc"]);
  });

  it("sends what waits before anything else the run says", async () => {
    const run = running(async (ctx) => {
      many(ctx);
      ctx.print("stdout", "1");
      ctx.emit([{ kind: "text/x-ansi", data: { stream: "stdout", text: "2" } }]);
      ctx.print("stdout", "3");
      ctx.step("four");
      ctx.print("stdout", "5");
      await ctx.input();
      ctx.print("stdout", "7");
      return "ok";
    });
    await vi.advanceTimersByTimeAsync(0);
    run.send({ id: "input-1", result: { eof: true } });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.said().slice(500)).toEqual([
      "stdout:1",
      "stdout:2",
      "stdout:3",
      "playground/progress",
      "stdout:5",
      "playground/input",
      "stdout:7",
      "answer",
    ]);
  });

  it("sends what waits before an error", async () => {
    const failed = running(async (ctx) => {
      many(ctx);
      ctx.print("stderr", "last words");
      throw new Error("no");
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(failed.said().slice(500)).toEqual(["stderr:last words", "error"]);
  });

  // A runtime that calls them from the middle of its own code is left half way by an error (D186).
  it("throws nothing once the run is over, sends no more of it and says so", async () => {
    let ctx = {} as ProduceContext;
    const { runItems, runLines } = METHOD.produce.limits;
    const text = (data: string): Item => ({ kind: "text/plain", data });
    const over = () => {
      ctx.step("late");
      return [ctx.print("stdout", "late"), ctx.emit([text("late")])];
    };

    const cancelled = running(async (given) => {
      ctx = given;
      many(ctx);
      expect(ctx.print("stdout", "unsent")).toBe(true);
      await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve));
      expect(over()).toEqual([false, false]);
      return "ok";
    });
    await vi.advanceTimersByTimeAsync(0);
    cancelled.send({ method: "$/cancelRequest", params: { id: 2 } });
    await vi.advanceTimersByTimeAsync(100);
    expect(cancelled.said().slice(500)).toEqual(["error"]);

    const answered = running(async (given) => {
      ctx = given;
      return "ok";
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(over()).toEqual([false, false]);
    await vi.advanceTimersByTimeAsync(100);
    expect(answered.said()).toEqual(["answer"]);

    // The host ends the run by the message that goes past the bound, so that one is sent.
    const loops: ((ctx: ProduceContext) => boolean[])[] = [
      ({ print }) => [print("stdout", "\n".repeat(runLines)), print("stdout", "\n")],
      ({ emit }) => [emit(Array(runItems).fill(text("x"))), emit([text("x")])],
    ];
    for (const loop of loops) {
      const long = running(async (given) => {
        ctx = given;
        expect(loop(ctx)).toEqual([true, false]);
        expect(over()).toEqual([false, false]);
        return "ok";
      });
      await vi.advanceTimersByTimeAsync(100);
      expect(long.said()).toHaveLength(3);
      expect(long.said().at(-1)).toBe("too long");
    }
  });

  it("shows of a text that goes past the bound what still fits, cut between lines (D233)", async () => {
    const { runLines, runLength } = METHOD.produce.limits;
    const red = (lines: number) => `\u001b[31m${"r\n".repeat(lines)}`;
    const lines = red(runLines + 1000);
    const ansi = (text: string): Item => ({
      kind: "text/x-ansi",
      data: { stream: "stdout", text },
    });
    const shown = (run: { said(): string[] }) => run.said()[0] ?? "";
    for (const program of [
      async ({ print }: ProduceContext) => {
        print("stdout", lines);
        return "ok" as const;
      },
      async () => ({ status: "ok" as const, items: [ansi(lines)] }),
    ]) {
      const run = running(program);
      await vi.advanceTimersByTimeAsync(0);
      // The style in force ends with what is shown.
      expect(shown(run) === `stdout:${red(runLines)}\u001b[0m`).toBe(true);
      // The host ends the run by the rest, which goes past.
      expect(run.said()).toHaveLength(3);
      expect(run.said().at(-1)).toBe("too long");
    }
    // By characters: a message each, the last cut at the end of a line.
    const wide = `${"x".repeat(1_000_000)}\n`;
    const long = running(async ({ print }) => {
      print("stdout", wide.repeat(40));
      return "ok";
    });
    await vi.advanceTimersByTimeAsync(0);
    const texts = long
      .said()
      .slice(0, -2)
      .join("")
      .replaceAll(/stdout:|\|/g, "");
    expect(texts === wide.repeat(Math.floor(runLength / wide.length))).toBe(true);
    expect(long.said().at(-1)).toBe("too long");
  });

  it("keeps the first half of a surrogate pair until the second comes, or the run ends", async () => {
    const run = running(async ({ print }) => {
      print("stdout", "a\ud83d");
      print("stdout", "\ude00b");
      print("stdout", "\ud83d");
      return "ok";
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.said()).toEqual(["stdout:a", "stdout:\u{1f600}b", "stdout:\ud83d", "answer"]);
  });
});

it("shows that a program began, and what it printed before it hangs, in a worker that never yields again (D180)", async () => {
  // The library in a thread of its own: only what was posted before the loop can arrive.
  const worker = new Worker(
    new URL(
      `data:text/javascript,${encodeURIComponent(`
        import { parentPort } from "node:worker_threads";
        import { serve } from ${JSON.stringify(new URL("./index.ts", import.meta.url).href)};
        serve(
          { name: "toy", produce: { run: ({ print }) => {
            for (const line of ["one", "two", "three"]) print("stdout", line + "\\n");
            for (;;);
          } } },
          { post: (m) => parentPort.postMessage(m), listen: (h) => parentPort.on("message", h) },
        );`)}`,
    ),
  );
  try {
    const heard: string[] = [];
    await new Promise<void>((shown, failed) => {
      worker.on("error", failed);
      worker.on("message", (text: string) => {
        const message = JSON.parse(text) as Message;
        if (ofRun(message)) heard.push(said(message));
        if (heard.length === 4) shown();
      });
      for (const text of OPEN) worker.postMessage(text);
    });
    expect(heard).toEqual(["begins", "stdout:one\n", "stdout:two\n", "stdout:three\n"]);
  } finally {
    await worker.terminate();
  }
});
