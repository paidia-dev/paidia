// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The worker of the `canvas` test package (docs/plan.md D203): the document's first word names the
 * program. `tests/canvas.spec.ts` bundles it. What a hostile program sends past the library goes by
 * `raw()`, as any package's own worker could send it.
 */
import { type Canvas, type ProduceContext, serve } from "../../../packages/worker/index.ts";

const KIND = "application/vnd.playground.canvas+json";
const size = { width: 200, height: 100 };

/** Makes the whole of `canvas` one colour. */
function fill({ context, width, height }: Canvas, colour: string): void {
  context.fillStyle = colour;
  context.fillRect(0, 0, width, height);
}

/** The answers to what `raw()` asked, by its id. */
const answers = new Map<string, (answer: { result?: unknown; error?: { message: string } }) => void>();
/** The run that goes on, as its request is named. */
let run: unknown;
addEventListener("message", (event) => {
  if (typeof event.data !== "string") return;
  const message = JSON.parse(event.data);
  if (message.method === "playground/produce") run = message.id;
  if (!("method" in message)) answers.get(message.id)?.(message);
});
let asked = 0;
/** A canvas asked for past the library: what the host says to it. */
const raw = (params: object) =>
  new Promise<string>((resolve) => {
    const id = `raw-${++asked}`;
    answers.set(id, ({ error }) => resolve(error ? "blocked" : "given"));
    const all = { request: run, ...size, alt: "raw", ...params };
    postMessage(JSON.stringify({ jsonrpc: "2.0", id, method: "playground/canvas", params: all }));
  });

/** The canvas of an earlier run, on which a program draws on. */
let kept: Canvas | undefined;
let painting: ReturnType<typeof setInterval> | undefined;

type Program = (ctx: ProduceContext, say: (line: string) => void) => Promise<unknown>;
const PROGRAMS: Record<string, Program> = {
  /** Green, blue after half a second, which its words say too; a line for each second. */
  async clock(ctx, say) {
    const canvas = await ctx.canvas({ ...size, alt: "A green clock." });
    let seconds = 0;
    await canvas?.animate((time) => {
      fill(canvas, time < 500 ? "#00a000" : "#0000d0");
      if (time >= 500) canvas.describe("A blue clock.");
      if (time < (seconds + 1) * 1000) return;
      seconds++;
      say(`second ${seconds}`);
    });
  },
  /** Says what the reader does on it, and is red while the right arrow is down. */
  async game(ctx, say) {
    const canvas = await ctx.canvas({ ...size, alt: "A game.", keys: true, pointer: true });
    if (!canvas) return;
    let right = false;
    canvas.listen((event) => {
      if (event.type === "pointer") say(`at ${Math.round(event.x)} ${Math.round(event.y)} ${event.buttons}`);
      else {
        if (event.key === "ArrowRight") right = event.down;
        say(`${event.key} ${event.down ? "down" : "up"}`);
      }
    });
    await canvas.animate(() => fill(canvas, right ? "#d00000" : "#00a000"));
  },
  /** One picture, then it computes for ever. */
  async stuck(ctx) {
    const canvas = await ctx.canvas({ ...size, alt: "One picture." });
    if (!canvas) return;
    await canvas.frame();
    fill(canvas, "#00a000");
    await canvas.frame();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    for (;;);
  },
  /** As the page shows it: its scheme and its pixels for a unit. */
  async look(ctx, say) {
    const canvas = await ctx.canvas({ ...size, alt: "How it is shown." });
    let last = "";
    await canvas?.animate(() => {
      fill(canvas, canvas.scheme === "dark" ? "#0000d0" : "#00a000");
      const now = `${canvas.scheme} ${canvas.ratio} ${canvas.surface.width}`;
      if (now !== last) say(now);
      last = now;
    });
  },
  /**
   * Draws green, and red on its canvas once it is stopped, for as long as its worker lives. It begins
   * after 300 ms: what it draws as it hears of Stop is its last picture.
   */
  async keep(ctx, say) {
    const canvas = await ctx.canvas({ ...size, alt: "Kept." });
    if (!canvas) return;
    ctx.signal.addEventListener("abort", () => {
      kept = canvas;
      clearInterval(painting);
      setTimeout(() => {
        painting = setInterval(() => fill(canvas, "#d00000"), 10);
      }, 300);
    });
    let first = true;
    await canvas.animate(() => {
      fill(canvas, "#00a000");
      if (first) say("drawn");
      first = false;
    });
  },
  /** Draws blue, while the canvas of the last run is still painted red. */
  async again(ctx, say) {
    const canvas = await ctx.canvas({ ...size, alt: "The next run." });
    let first = true;
    await canvas?.animate(() => {
      if (kept) fill(kept, "#d00000");
      fill(canvas, "#0000d0");
      if (first) say(kept ? "drawn again" : "nothing was kept");
      first = false;
    });
  },
  /** Asks for more than it may have. */
  async hostile(ctx, say) {
    say(`too large: ${await raw({ width: 4001 })}`);
    say(`without words: ${await raw({ alt: "" })}`);
    if (!ctx.host.features.includes("canvas")) {
      say(`unnamed: ${await raw({})}`);
      return;
    }
    const canvas = await ctx.canvas({ width: 4000, height: 4000, alt: "As large as it may be.", keys: true });
    if (!canvas) return;
    say(`second: ${await raw({})}`);
    say(`pixels: ${canvas.surface.width * canvas.surface.height <= 2 ** 24}`);
    await canvas.animate(() => fill(canvas, "#d00000"));
  },
  /** Pictures without a pause, and a message with each. */
  async flood(ctx) {
    const canvas = await ctx.canvas({ ...size, alt: "A flood." });
    if (!canvas) return;
    fill(canvas, "#d00000");
    for (let i = 0; ; i++) {
      fill(canvas, i % 2 ? "#d00000" : "#0000d0");
      const params = { request: run, alt: `Picture ${i}.`, held: false };
      postMessage(JSON.stringify({ jsonrpc: "2.0", method: "playground/canvasState", params }));
      if (i % 100 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  },
};

serve({
  name: "canvas",
  outputs: [
    {
      id: "run",
      title: "Picture",
      triggers: ["run"],
      kinds: [KIND, "image/png", "text/plain", "text/x-ansi"],
      timeoutMs: 3000,
    },
    { id: "about", title: "About", triggers: ["demand"], kinds: ["text/plain"] },
  ],
  produce: {
    async run(ctx) {
      const program = PROGRAMS[ctx.document.text.trim()];
      if (!program) return "error";
      await program(ctx, (line) => ctx.print("stdout", `${line}\n`));
      return "ok";
    },
    about: () => ({ status: "ok", items: [{ kind: "text/plain", data: "A canvas." }] }),
  },
});
