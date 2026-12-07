// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `worker exec`: a worker that runs the reader's code natively, as a program
 * on a remote (docs/plan.md D99, docs/remote.md). It speaks the package
 * protocol on stdio (`stdioEndpoint()`), so the remote's jail holds it and every
 * program it starts: a step is a command, run in the jail's working directory
 * with the document saved as a file, and its output becomes items.
 *
 *   worker exec <package-dir> <worker> --file main.c
 *       --step 'build=["/store/…/cc","-o","main","{file}"]' --diagnostics build
 *       --step 'run=["./main"]'
 *
 * The package's own outputs (its manifest) are served; an output whose id is a
 * step's name runs the steps up to that one, any other output runs them all.
 * A step that exits non-zero ends the run with status `error`. The output of
 * a step is a text item per stream, shown as it comes; a step marked
 * `--diagnostics` is shown when it ends, its `file:line:column: severity: message`
 * lines (the shape compilers share; the column and the severity may be left out,
 * an error then) as diagnostics on the document and the other lines as text. The last step gets the output's `argv` and
 * the reader's `stdin` where the output takes them.
 *
 * Commands are data: nothing here names a language. Imports only the protocol
 * layer and the worker library (D77); the remote, which is AGPL, is not
 * imported, so the `paidia` command can carry it.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import {
  type Diagnostic,
  formatIssues,
  type Item,
  type OutputDecl,
  manifestSchema,
  validate,
} from "../protocol/index.ts";
import { type Endpoint, type ProduceContext, serve, stdioEndpoint } from "../worker/index.ts";

export interface ExecStep {
  name: string;
  argv: string[];
  /** Show the step's `file:line:column: severity: message` lines as diagnostics. */
  diagnostics?: boolean;
}

export interface ExecConfig {
  /** The name the document is saved as, in the working directory. */
  file: string;
  steps: ExecStep[];
  /** Text a step may produce in all before it is stopped (default 256 KiB). */
  maxOutputBytes?: number;
}

const DEFAULT_MAX_OUTPUT = 256 * 1024;
/** How often a growing output is sent again, in ms. */
const FLUSH_MS = 50;

/** The configuration a command line gives; throws a message for a wrong one. */
export function parseExecArgs(args: string[]): { dir: string; worker: string; config: ExecConfig } {
  const { positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      file: { type: "string" },
      step: { type: "string", multiple: true },
      diagnostics: { type: "string", multiple: true },
      "max-output": { type: "string" },
    },
  });
  const [dir, worker] = positionals;
  if (!dir || !worker) throw new Error("worker exec needs a package directory and a worker");
  const option = (name: string) =>
    tokens.flatMap((t) => (t.kind === "option" && t.name === name ? [t.value ?? ""] : []));
  const file = option("file")[0];
  if (file === undefined || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file))
    throw new Error("--file names the saved document: letters, digits, dots, dashes (no path)");
  const steps: ExecStep[] = option("step").map((text) => {
    const at = text.indexOf("=");
    const name = text.slice(0, at);
    let argv: unknown;
    try {
      argv = JSON.parse(text.slice(at + 1));
    } catch {
      argv = undefined;
    }
    if (
      at < 1 ||
      !/^[a-z][a-z0-9-]{0,31}$/.test(name) ||
      !Array.isArray(argv) ||
      argv.length === 0 ||
      !argv.every((a) => typeof a === "string")
    )
      throw new Error(`--step wants <name>=<JSON array of strings>, not ${text.slice(0, 60)}`);
    return { name, argv: argv as string[] };
  });
  if (steps.length === 0) throw new Error("worker exec needs at least one --step");
  if (new Set(steps.map((s) => s.name)).size !== steps.length)
    throw new Error("two steps share a name");
  for (const name of option("diagnostics")) {
    const step = steps.find((s) => s.name === name);
    if (!step) throw new Error(`--diagnostics ${name}: no such step`);
    step.diagnostics = true;
  }
  const max = option("max-output")[0];
  return {
    dir,
    worker,
    config: { file, steps, ...(max === undefined ? {} : { maxOutputBytes: Number(max) }) },
  };
}

// An optional `prog: ` prefix, the file, the line, an optional column, an optional severity
// (an error without one), the message: `main.c:2:3: error: …`, `tool: main.c:1: …`.
const GNU =
  /^(?:[\w.-]+:\s+)?([^\s:][^:]*):(\d+):(?:(\d+):)?\s*(?:(fatal error|error|warning|note|info|hint):\s*)?(.*)$/;
const SEVERITY = { "fatal error": 1, error: 1, warning: 2, note: 3, info: 3, hint: 4 } as const;

/** The match of a line that is a diagnostic on `file`, if it is one. */
function diagnosticLine(line: string, file: string): RegExpExecArray | undefined {
  const m = GNU.exec(line.replace(/\r$/, ""));
  if (!m) return undefined;
  const name = (m[1] as string).replace(/^(\.\/)+/, "");
  return name === file || name.endsWith(`/${file}`) ? m : undefined;
}

/** The output without the lines that are diagnostics on `file`: what is left to show as text. */
export function withoutDiagnostics(output: string, file: string): string {
  return output
    .split("\n")
    .filter((line) => !diagnosticLine(line, file))
    .join("\n");
}

/**
 * The diagnostics in a program's output: the `file:line:column: severity:
 * message` lines that name `file`, on the document's lines (`text`).
 */
export function parseDiagnostics(output: string, file: string, text: string): Diagnostic[] {
  const lines = text.split("\n");
  const found: Diagnostic[] = [];
  for (const line of output.split("\n")) {
    const m = diagnosticLine(line, file);
    if (!m) continue;
    const row = Math.max(0, Number(m[2]) - 1);
    const at = m[3] === undefined ? undefined : Math.max(0, Number(m[3]) - 1);
    const end = lines[row]?.length ?? 0;
    found.push({
      range: {
        start: { line: row, character: at ?? 0 },
        end: { line: row, character: at === undefined ? end : at + 1 },
      },
      severity: m[4] === undefined ? 1 : SEVERITY[m[4] as keyof typeof SEVERITY],
      message: (m[5] as string).trim(),
      source: "exec",
    });
  }
  return found;
}

interface Finished {
  code: number | null;
  signal: NodeJS.Signals | null;
}

/** Runs `argv` in `cwd`; `onOutput` gets each stream's text. Ends the process group when `signal` aborts. */
function run(
  argv: string[],
  options: {
    cwd: string;
    stdin: string | undefined;
    signal: AbortSignal;
    onOutput(stream: "stdout" | "stderr", text: string): boolean;
  },
): Promise<Finished> {
  return new Promise((resolveRun, reject) => {
    const [file, ...args] = argv as [string, ...string[]];
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: process.env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const end = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        // already gone
      }
    };
    options.signal.addEventListener("abort", end, { once: true });
    child.once("error", reject);
    // A program that does not read its input closes the pipe: not an error.
    child.stdin.on("error", () => {});
    child.stdin.end(options.stdin ?? "");
    for (const stream of ["stdout", "stderr"] as const) {
      const decoder = new TextDecoder("utf-8");
      child[stream].on("data", (chunk: Uint8Array) => {
        if (!options.onOutput(stream, decoder.decode(chunk, { stream: true }))) end();
      });
    }
    child.once("close", (code, signal) => {
      options.signal.removeEventListener("abort", end);
      // Whatever the program left running goes with it.
      end();
      resolveRun({ code, signal });
    });
  });
}

/** The server for `config`: the package's outputs, run as steps. */
export async function execServer(dir: string, workerId: string, config: ExecConfig) {
  const manifest = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!manifest.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(manifest.issues)}`);
  const worker = manifest.value.workers.find((w) => w.id === workerId);
  if (!worker) throw new Error(`${dir}: no worker ${workerId}`);
  const outputs: OutputDecl[] = worker.serves.includes("outputs") ? manifest.value.outputs : [];
  const work = resolve(process.env["PLAYGROUND_WORK"] ?? process.cwd());
  const limit = config.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;

  async function produce(output: string, ctx: ProduceContext) {
    const stop = config.steps.findIndex((s) => s.name === output);
    const steps = stop < 0 ? config.steps : config.steps.slice(0, stop + 1);
    const path = resolve(work, config.file);
    if (!path.startsWith(work + sep)) throw new Error("the file leaves the working directory");
    await mkdir(work, { recursive: true });
    await writeFile(path, ctx.document.text);
    const diagnostics: Diagnostic[] = [];
    let produced = 0;
    let stopped = false;
    for (const [index, step] of steps.entries()) {
      ctx.step(step.name);
      const last = index === steps.length - 1;
      const argv = [
        ...step.argv.map((a) => a.replaceAll("{file}", config.file)),
        ...(last ? (ctx.argv ?? []) : []),
      ];
      const shown = { stdout: "", stderr: "" };
      const sent = { stdout: "", stderr: "" };
      let all = "";
      let flushed = 0;
      const flush = (force: boolean) => {
        const now = Date.now();
        // A step with diagnostics shows them as diagnostics, and the rest of its output when it ends.
        if (!force && (step.diagnostics || now - flushed < FLUSH_MS)) return;
        flushed = now;
        for (const stream of ["stdout", "stderr"] as const) {
          const text = step.diagnostics
            ? withoutDiagnostics(shown[stream], config.file)
            : shown[stream];
          if (text === sent[stream] || text.trim() === "") continue;
          const first = sent[stream] === "";
          sent[stream] = text;
          const item: Item = {
            id: `${step.name}-${stream}`,
            ...(first ? {} : { op: "replace" as const }),
            kind: "text/x-ansi",
            data: { stream, text },
          };
          ctx.emit([item]);
        }
      };
      let truncated = false;
      const finished = await run(argv, {
        cwd: work,
        stdin: last ? ctx.stdin : undefined,
        signal: ctx.signal,
        onOutput: (stream, text) => {
          produced += text.length;
          all += text;
          if (produced > limit) {
            if (!truncated) shown[stream] += `\n[output stopped: over ${limit} bytes]\n`;
            truncated = true;
            flush(true);
            return false;
          }
          shown[stream] += text;
          flush(false);
          return true;
        },
      }).catch((error: unknown) => {
        shown.stderr += `${step.name}: ${error instanceof Error ? error.message : String(error)}\n`;
        return { code: 127, signal: null } as Finished;
      });
      flush(true);
      if (step.diagnostics)
        diagnostics.push(...parseDiagnostics(all, config.file, ctx.document.text));
      const failed = truncated || finished.signal !== null || finished.code !== 0;
      if (failed) {
        stopped = true;
        if (finished.signal !== null && !truncated && !ctx.signal.aborted)
          ctx.emit([{ kind: "text/plain", data: `${step.name}: ended by ${finished.signal}\n` }]);
        else if (finished.code !== null && finished.code !== 0 && !truncated)
          ctx.emit([{ kind: "text/plain", data: `${step.name}: exit status ${finished.code}\n` }]);
        break;
      }
      if (ctx.signal.aborted) break;
    }
    if (diagnostics.length > 0)
      ctx.emit([
        {
          id: "diagnostics",
          kind: "application/vnd.playground.diagnostics+json",
          data: diagnostics,
        },
      ]);
    return stopped ? "error" : ("ok" as const);
  }

  return {
    name: "exec",
    outputs,
    produce: Object.fromEntries(
      outputs.map((o) => [o.id, (ctx: ProduceContext) => produce(o.id, ctx)]),
    ),
  };
}

/** Runs the worker on `endpoint` (the process's stdio unless given). */
export async function runExec(
  args: string[],
  endpoint: Endpoint = stdioEndpoint(),
): Promise<number> {
  let parsed: ReturnType<typeof parseExecArgs>;
  try {
    parsed = parseExecArgs(args);
    const server = await execServer(parsed.dir, parsed.worker, parsed.config);
    serve(server, endpoint);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  // `serve` ends the process on `exit` or when stdin does.
  return new Promise<number>(() => {});
}
