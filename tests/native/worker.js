import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { serve, stdioEndpoint, traceItem } from "@paidia/worker";

const [tool] = process.argv.slice(2);

/** Runs the tool in `cwd`, and gives its exit status and the steps that it wrote to the descriptor 3. */
const run = (ctx, cwd) =>
  new Promise((resolve, reject) => {
    // `detached`: a process group, so that what the program started ends with it.
    const child = spawn(tool, ["steps", "main.src"], {
      cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe", "pipe"],
    });
    const stop = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {} // it has ended
    };
    child.once("error", reject);
    // Stop was pressed, or the run's time is over.
    ctx.signal.addEventListener("abort", stop);
    if (ctx.signal.aborted) stop();
    for (const stream of ["stdout", "stderr"])
      child[stream].setEncoding("utf8").on("data", (text) => {
        // `false`: the run is over, by Stop or because it printed too much.
        if (!ctx.print(stream, text)) stop();
      });
    const steps = [];
    createInterface({ input: child.stdio[3] }).on("line", (json) => {
      if (steps.length > 1000) return; // a trace holds 1,000, and says that there were more
      try {
        const { line, sum } = JSON.parse(json);
        steps.push({
          title: `Line ${line + 1}`,
          range: { start: { line, character: 0 }, end: { line: line + 1, character: 0 } },
          items: [{ kind: "text/plain", data: `sum = ${sum}\n` }],
        });
      } catch {} // no step: a program that the tool starts may write there too
    });
    child.once("close", (code) => {
      stop();
      resolve({ code, steps });
    });
  });

serve(
  {
    name: "my-language",
    // Runs may go side by side, since each has a directory and a process of its own.
    sideBySide: ["run"],
    produce: {
      async run(ctx) {
        // PAIDIA_WORK is one directory for all runs of a reader.
        const cwd = await mkdtemp(join(process.env.PAIDIA_WORK, "run-"));
        try {
          await writeFile(join(cwd, "main.src"), ctx.document.text);
          const { code, steps } = await run(ctx, cwd);
          return {
            status: code === 0 ? "ok" : "error",
            items: steps.length ? [traceItem(steps)] : [],
          };
        } finally {
          // One that the program locked stays until the session ends, and fails no run.
          await rm(cwd, { recursive: true, force: true }).catch(() => {});
        }
      },
    },
  },
  stdioEndpoint(),
);
