// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `worker exec`: a worker that runs the reader's code natively, as a program
 * on a remote (docs/plan.md D99, docs/remote.md). It speaks the package
 * protocol on stdio (`stdioEndpoint()`), so the remote's jail holds it and every
 * program it starts: a step is a command, run with the document saved as a file, and its output
 * becomes items.
 *
 *   worker exec <package-dir> <worker> --file main.c
 *       --step 'build=["/store/…/cc","-o","main","{file}"]' --diagnostics build
 *       --step 'run=["./main"]'
 *
 * The package's own outputs (its manifest) are served; an output whose id is a
 * step's name runs the steps up to that one, any other output runs them all.
 * Each run starts in a new, empty directory in the working directory (`PAIDIA_WORK`), removed after it
 * (./native-files.ts), so runs go side by side (D248). That keeps honest programs apart: all of a session
 * run as one user, so one can reach what another writes. The session is the wall (its jail), not the run.
 * A step that exits non-zero ends the run with status `error`. The output of
 * a step is shown as it comes (`ctx.print`); a step marked
 * `--diagnostics` is shown when it ends, its `file:line:column: severity: message`
 * lines (the shape compilers share; the column and the severity may be left out,
 * an error then) as diagnostics on the document and the other lines as text. The last step gets the output's `argv` and
 * the reader's `stdin` where the output takes them: the remote holds a run to what
 * the manifest declares before it comes here (docs/protocol.md §8.1).
 *
 * Commands are data: nothing here names a language. Imports only the protocol
 * layer and the worker library (D77); the remote, which is AGPL, is not
 * imported, so the `paidia` command can carry it.
 */
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  type Diagnostic,
  formatIssues,
  type OutputDecl,
  manifestSchema,
  validate,
} from "../protocol/index.ts";
import {
  type Endpoint,
  type ProduceContext,
  type Server,
  type Status,
  serve,
  stdioEndpoint,
  type TextDocument,
} from "../worker/index.ts";
import { UsageError } from "./cli-table.ts";
import { scratch } from "./native-files.ts";

export interface ExecStep {
  name: string;
  argv: string[];
  /** Show the step's `file:line:column: severity: message` lines as diagnostics. */
  diagnostics?: boolean;
}

export interface ExecConfig {
  /** The name the document is saved as, in the run's directory. */
  file: string;
  steps: ExecStep[];
  /** What a run may print in all before it is stopped (default 256 KiB). */
  maxOutputBytes?: number;
}

const DEFAULT_MAX_OUTPUT = 256 * 1024;
/** How often a program that has ended is looked at while something still holds its output open. */
const LOOK_AGAIN_MS = 100;

/** The options of `worker exec` as `parseArgs` read them (./worker-commands.ts). */
export interface ExecValues {
  file?: string | undefined;
  step?: string[] | undefined;
  diagnostics?: string[] | undefined;
  "max-output"?: string | undefined;
}

/** The configuration the options give; throws a `UsageError` for a wrong one. */
export function execConfig(values: ExecValues): ExecConfig {
  const { file } = values;
  if (file === undefined || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file))
    throw new UsageError(
      "--file names the saved document: letters, digits, dots, dashes (no path)",
    );
  const steps: ExecStep[] = (values.step ?? []).map((text) => {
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
      throw new UsageError(`--step wants <name>=<JSON array of strings>, not ${text.slice(0, 60)}`);
    return { name, argv: argv as string[] };
  });
  if (steps.length === 0) throw new UsageError("worker exec needs at least one --step");
  if (new Set(steps.map((s) => s.name)).size !== steps.length)
    throw new UsageError("two steps share a name");
  for (const name of values.diagnostics ?? []) {
    const step = steps.find((s) => s.name === name);
    if (!step) throw new UsageError(`--diagnostics ${name}: no such step`);
    step.diagnostics = true;
  }
  const max = values["max-output"];
  if (max !== undefined && !/^[1-9]\d*$/.test(max))
    throw new UsageError(`--max-output wants a number of bytes, not ${max}`);
  return { file, steps, ...(max === undefined ? {} : { maxOutputBytes: Number(max) }) };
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

/**
 * What a program printed, in two parts: the lines of the form `file:line:column: severity: message`
 * that name `file`, as diagnostics on the document's `text`, and all others.
 */
function readDiagnostics(
  lines: readonly { stream: Stream; text: string }[],
  file: string,
  text: string,
): { diagnostics: Diagnostic[]; rest: { stream: Stream; text: string }[] } {
  const rest = lines.filter((line) => !diagnosticLine(line.text.trimEnd(), file));
  const all = lines.map((line) => line.text.trimEnd()).join("\n");
  return {
    diagnostics: parseDiagnostics(all, file, text),
    rest: rest.some((line) => line.text.trim() !== "") ? rest : [],
  };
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

type Stream = "stdout" | "stderr";

/** What a step printed, in the order in which it came: whole lines, but for the last of each stream. */
class Printed {
  readonly lines: { stream: Stream; text: string }[] = [];
  readonly #open: Record<Stream, string> = { stdout: "", stderr: "" };

  add(stream: Stream, text: string): void {
    if (!text.includes("\n")) {
      this.#open[stream] += text;
      return;
    }
    const parts = (this.#open[stream] + text).split(/(?<=\n)/);
    this.#open[stream] = parts.at(-1)?.endsWith("\n") ? "" : (parts.pop() ?? "");
    for (const line of parts) this.lines.push({ stream, text: line });
  }

  end(): void {
    for (const stream of ["stdout", "stderr"] as const)
      if (this.#open[stream] !== "") this.lines.push({ stream, text: this.#open[stream] });
  }
}

/** How a step ended. */
interface Ended {
  code: number | null;
  signal: NodeJS.Signals | null;
  /** It was stopped because the run printed more than it may. */
  over: boolean;
}

interface Running {
  /** The run's directory. */
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdin: string | undefined;
  signal: AbortSignal;
  /** The bytes that the run may still print. */
  room: { left: number };
  /** Takes the output as it comes; `false` ends the program. */
  say(stream: Stream, text: string): boolean;
}

/**
 * Runs `argv` until it and its process group have ended, which an abort of `signal` ends. A process that
 * left the group (a compiler's server, say) may hold the output open for ever: nobody waits for it.
 */
function run(argv: string[], { cwd, env, stdin, signal, room, say }: Running): Promise<Ended> {
  // An abort that came before says nothing more: the program would run on.
  if (signal.aborted) return Promise.resolve({ code: null, signal: "SIGKILL", over: false });
  return new Promise((resolveRun, reject) => {
    const [file, ...args] = argv as [string, ...string[]];
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    let over = false;
    /** Signals the group; whether it was there. */
    const group = (by: "SIGKILL" | 0): boolean => {
      try {
        return child.pid !== undefined && process.kill(-child.pid, by);
      } catch {
        return false;
      }
    };
    const end = () => void group("SIGKILL");
    let again: NodeJS.Timeout | undefined;
    child.once("exit", () => {
      let gone = false;
      again = setInterval(() => {
        if (gone) for (const stream of [child.stdout, child.stderr]) stream.destroy();
        // Looked at twice: what the group wrote last is read in between.
        gone = signal.aborted || over || !group(0);
      }, LOOK_AGAIN_MS);
    });
    signal.addEventListener("abort", end, { once: true });
    child.once("error", reject);
    // A program that does not read its input closes the pipe: not an error.
    child.stdin.on("error", () => {});
    child.stdin.end(stdin ?? "");
    for (const stream of ["stdout", "stderr"] as const) {
      const decoder = new TextDecoder("utf-8");
      child[stream].on("data", (chunk: Uint8Array) => {
        if (over) return;
        const fits = chunk.subarray(0, room.left);
        room.left -= fits.length;
        const goesOn = say(stream, decoder.decode(fits, { stream: true }));
        over = fits.length < chunk.length;
        if (over || !goesOn) end();
      });
      child[stream].once("end", () => {
        // The first bytes of a character that never came whole.
        if (!over) say(stream, decoder.decode());
      });
    }
    child.once("close", (code, by) => {
      signal.removeEventListener("abort", end);
      clearInterval(again);
      // Whatever the program left running goes with it.
      end();
      resolveRun({ code, signal: by, over });
    });
  });
}

/** The server for `config`: the package's outputs, run as steps; `ended` ends every step that runs. */
export async function execServer(
  dir: string,
  workerId: string,
  config: ExecConfig,
  ended?: AbortSignal,
): Promise<Server> {
  const manifest = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!manifest.ok) throw new Error(`${dir}/manifest.json:\n${formatIssues(manifest.issues)}`);
  const worker = manifest.value.workers.find((w) => w.id === workerId);
  if (!worker) throw new Error(`${dir}: no worker ${workerId}`);
  const outputs: OutputDecl[] = worker.serves.includes("outputs") ? manifest.value.outputs : [];
  const work = resolve(process.env["PAIDIA_WORK"] ?? process.cwd());
  const limit = config.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
  const directories = scratch(work);
  /** A program's environment: the worker's own, but what names the one directory of all runs names this run's. */
  const envOf = (here: string): NodeJS.ProcessEnv => ({
    ...process.env,
    PWD: here,
    ...(process.env["HOME"] === work ? { HOME: here } : {}),
  });

  /** Does `work` in a directory of its own, which holds the document. */
  async function inDirectory<T>(
    prefix: string,
    document: TextDocument,
    work: (here: string) => Promise<T>,
  ): Promise<T> {
    const here = await directories.make(prefix);
    try {
      await writeFile(join(here, config.file), document.text, { flag: "wx" });
      return await work(here);
    } finally {
      directories.remove(here);
    }
  }

  async function steps(output: OutputDecl, ctx: ProduceContext, here: string) {
    const stop = config.steps.findIndex((s) => s.name === output.id);
    const wanted = stop < 0 ? config.steps : config.steps.slice(0, stop + 1);
    const room = { left: limit };
    const found: Diagnostic[] = [];
    let status: Status = "ok";
    for (const step of wanted) {
      ctx.step(step.name);
      const last = step === wanted.at(-1);
      const printed = new Printed();
      // A step with diagnostics shows them as diagnostics, and the rest of its output when it ends.
      const say = (stream: Stream, text: string): boolean => {
        if (!step.diagnostics) return ctx.print(stream, text);
        printed.add(stream, text);
        return true;
      };
      const { code, signal, over } = await run(argvOf(step, last ? ctx.argv : undefined), {
        cwd: here,
        env: envOf(here),
        stdin: last ? ctx.stdin : undefined,
        signal: ended ? AbortSignal.any([ctx.signal, ended]) : ctx.signal,
        room,
        say,
      }).catch((error: unknown): Ended => {
        say("stderr", `${step.name}: ${error instanceof Error ? error.message : String(error)}\n`);
        return { code: 127, signal: null, over: false };
      });
      printed.end();
      const { diagnostics, rest } = readDiagnostics(printed.lines, config.file, ctx.document.text);
      found.push(...diagnostics);
      for (const { stream, text } of rest) ctx.print(stream, text);
      if (over) ctx.print("stderr", `\n[output stopped: over ${limit} bytes]\n`);
      else if (signal !== null)
        ctx.emit([{ kind: "text/plain", data: `${step.name}: ended by ${signal}\n` }]);
      else if (code !== 0)
        ctx.emit([{ kind: "text/plain", data: `${step.name}: exit status ${code}\n` }]);
      if (over || code !== 0) {
        status = "error";
        break;
      }
    }
    if (found.length > 0)
      ctx.emit([
        { id: "diagnostics", kind: "application/vnd.playground.diagnostics+json", data: found },
      ]);
    return status;
  }

  /** The step's command, on the document's name. */
  const argvOf = (step: ExecStep, more: readonly string[] = []) => [
    ...step.argv.map((a) => a.replaceAll("{file}", config.file)),
    ...more,
  ];

  return {
    name: "exec",
    // Each run has its own directory and programs.
    sideBySide: outputs.map(({ id }) => id),
    produce: Object.fromEntries(
      outputs.map((o) => [
        o.id,
        (ctx: ProduceContext) => inDirectory("run-", ctx.document, (here) => steps(o, ctx, here)),
      ]),
    ),
  };
}

/**
 * Runs the worker on `endpoint` (the process's stdio unless given) until `input` ends, or SIGTERM
 * comes: the host closes it when it is done, or asks. Every step still running ends with it: each
 * is a process group of its own, which nothing else would end outside a jail. The exit status: 0,
 * or 2 when the package has no such worker.
 */
export async function runExec(
  dir: string,
  worker: string,
  config: ExecConfig,
  endpoint: Endpoint = stdioEndpoint(),
  input: NodeJS.ReadableStream = process.stdin,
): Promise<number> {
  const ended = new AbortController();
  try {
    serve(await execServer(dir, worker, config, ended.signal), endpoint);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  return new Promise<number>((done) => {
    const end = () => {
      ended.abort();
      done(0);
    };
    input.once("end", end);
    process.once("SIGTERM", end);
  });
}
