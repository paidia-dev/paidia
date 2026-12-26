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
 * an error then) as diagnostics on the document and the other lines as text. The files beside
 * the reader's code lie beside the document, each under its name. The last step gets the output's `argv` and
 * the reader's `stdin` where the output takes them: the remote holds a run to what
 * the manifest declares before it comes here (docs/protocol.md §8.1).
 *
 * The pictures that a step marked `--shows` leaves in the run's directory are shown after its output.
 *
 * With `--check <step>` a worker that serves `lsp` too runs the steps up to that one whenever the reader pauses,
 * in a directory of its own, and publishes their diagnostics. The package names the step, since only its author
 * knows which command looks at the code and does not run it.
 *
 * Commands are data: nothing here names a language. Imports only the protocol
 * layer and the worker library (D77); the remote, which is AGPL, is not
 * imported, so the `paidia` command can carry it.
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import {
  defaultTimeout,
  type Diagnostic,
  formatIssues,
  type OutputDecl,
  manifestSchema,
  positionAt,
  type Range,
  type TextUnit,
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
import { PICTURES, Pictures, save, scratch } from "./native-files.ts";

export interface ExecStep {
  name: string;
  argv: string[];
  /** Show the step's `file:line:column: severity: message` lines as diagnostics: what its columns count. */
  diagnostics?: TextUnit;
  /** Show the pictures that the step leaves in the run's directory: their names, where `*` is any characters. */
  shows?: string[];
}

export interface ExecConfig {
  /** The name the document is saved as, in the run's directory. */
  file: string;
  steps: ExecStep[];
  /** The step that a check runs the steps up to, once the reader pauses: for a worker that serves `lsp`. */
  check?: string;
  /** What a run may print in all before it is stopped (default 256 KiB). */
  maxOutputBytes?: number;
}

const DEFAULT_MAX_OUTPUT = 256 * 1024;
/** The most lines of a step that are drawn on the code; any further one stays text. */
const MAX_DRAWN = 1000;
/** How often a program that has ended is looked at while something still holds its output open. */
const LOOK_AGAIN_MS = 100;
/** How long the reader has to stop typing before a check begins. */
const CHECK_AFTER_MS = 250;
/** How long a check may take where the package has no output that says how long a run may. */
const LONGEST_CHECK_MS = 5000;
/** How much of what a checker printed is shown where it names no place in the code, in characters. */
const MAX_SAID = 2000;

/** The options of `worker exec` as `parseArgs` read them (./worker-commands.ts). */
export interface ExecValues {
  file?: string | undefined;
  step?: string[] | undefined;
  diagnostics?: string[] | undefined;
  shows?: string[] | undefined;
  check?: string | undefined;
  "max-output"?: string | undefined;
}

/** The strings of a JSON array of them, which is not empty; else undefined. */
function strings(json: string): string[] | undefined {
  let read: unknown;
  try {
    read = JSON.parse(json);
  } catch {
    return undefined;
  }
  return Array.isArray(read) && read.length > 0 && read.every((s) => typeof s === "string")
    ? read
    : undefined;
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
    const argv = strings(text.slice(at + 1));
    if (at < 1 || !/^[a-z][a-z0-9-]{0,31}$/.test(name) || !argv)
      throw new UsageError(`--step wants <name>=<JSON array of strings>, not ${text.slice(0, 60)}`);
    return { name, argv };
  });
  if (steps.length === 0) throw new UsageError("worker exec needs at least one --step");
  if (new Set(steps.map((s) => s.name)).size !== steps.length)
    throw new UsageError("two steps share a name");
  for (const text of values.diagnostics ?? []) {
    const [name, unit = "utf-8", ...more] = text.split("=");
    const step = steps.find((s) => s.name === name);
    if (!step) throw new UsageError(`--diagnostics ${text}: no such step`);
    if ((unit !== "utf-8" && unit !== "utf-16") || more.length > 0)
      throw new UsageError(`--diagnostics ${text}: columns count utf-8 or utf-16`);
    if (step.diagnostics) throw new UsageError(`--diagnostics names the step ${name} twice`);
    step.diagnostics = unit;
  }
  for (const text of values.shows ?? []) {
    const at = text.indexOf("=");
    const step = steps.find((s) => s.name === text.slice(0, at));
    if (!step) throw new UsageError(`--shows ${text}: no such step`);
    if (step.shows) throw new UsageError(`--shows names the step ${step.name} twice`);
    const patterns = strings(text.slice(at + 1));
    if (!patterns?.every((p) => !p.includes("/") && Object.hasOwn(PICTURES, extname(p))))
      throw new UsageError(
        `--shows wants <step>=<JSON array of names without a path, each ending in ${Object.keys(PICTURES).join(", ")}>, not ${text.slice(0, 60)}`,
      );
    step.shows = patterns;
  }
  const { check } = values;
  if (check !== undefined) {
    const until = steps.findIndex((s) => s.name === check);
    if (until < 0) throw new UsageError(`--check ${check}: no such step`);
    if (!steps.slice(0, until + 1).some((s) => s.diagnostics))
      throw new UsageError(`--check ${check}: neither it nor a step before it has --diagnostics`);
  }
  const max = values["max-output"];
  if (max !== undefined && !/^[1-9]\d*$/.test(max))
    throw new UsageError(`--max-output wants a number of bytes, not ${max}`);
  return {
    file,
    steps,
    ...(check === undefined ? {} : { check }),
    ...(max === undefined ? {} : { maxOutputBytes: Number(max) }),
  };
}

// An optional `prog: ` prefix, the file, the line, an optional column, an optional severity
// (an error without one), the message: `main.c:2:3: error: …`, `tool: main.c:1: …`. The message takes any
// character (`s`): were there one that it cannot hold, a long line would be tried again from each of its spaces.
const GNU =
  /^(?:[\w.-]+:\s+)?([^\s:][^:]*):(\d+):(?:(\d+):)?\s*(?:(fatal error|error|warning|note|info|hint):\s*)?(.*)$/s;
const SEVERITY = { "fatal error": 1, error: 1, warning: 2, note: 3, info: 3, hint: 4 } as const;

interface Line {
  stream: Stream;
  text: string;
}

/** The range of a diagnostic on a document's `lines` at `row`, and at `column` of it if the tool gave one, both from 0. */
function rangeAt(
  lines: readonly string[],
  row: number,
  column: number | undefined,
  unit: TextUnit,
): Range {
  const line = Math.min(row, lines.length - 1);
  const its = lines[line] as string;
  const on = (start: number, end: number): Range => ({
    start: { line, character: start },
    end: { line, character: end },
  });
  const at = column === undefined ? 0 : positionAt(its, column, { unit }).character;
  // No column, or one behind the end, which would mark nothing.
  if (column === undefined || line !== row || at >= its.length) return on(0, its.length);
  // Bounded: it is looked for again for each line that the program printed.
  const word = /^(?:[\p{L}\p{M}\p{N}_]{1,256}|.)/su.exec(its.slice(at))?.[0] ?? "";
  return on(at, at + word.length);
}

/** The whole first line of the reader's code. */
const firstLineOf = ({ text, firstLine }: TextDocument): Range =>
  rangeAt(text.split("\n"), firstLine, undefined, "utf-16");

/** Where a document speaks of the file `name` beside it: at the name, else the first line of the reader's code. */
function rangeOf(name: string, document: TextDocument): Range {
  const { text, codeStart, codeEnd } = document;
  const at = text.slice(codeStart, codeEnd).indexOf(name);
  if (at < 0) return firstLineOf(document);
  const from = codeStart + at;
  return { start: positionAt(text, from), end: positionAt(text, from + name.length) };
}

/** What a program said in the directory `here`, without that directory's name, which differs in each run. */
const placeless = (said: string, here: string): string =>
  said.replaceAll(`${here}/`, "").replaceAll(here, ".");

/**
 * What a program printed in the directory `here`, in two parts: its `file:line:column: severity: message`
 * lines, as diagnostics, and all others. A path is taken as the program meant it, from `here`, and has to be
 * that of the document, which is saved as `file`; or of a file beside it, whose errors and warnings the document
 * reports (docs/protocol.md §4.2). `unit` is what the program counts its columns in.
 */
export function readDiagnostics(
  printed: readonly Line[],
  document: TextDocument,
  { here, file, unit }: { here: string; file: string; unit: TextUnit },
): { diagnostics: Diagnostic[]; rest: Line[] } {
  const beside = new Map(document.files.map(({ name }) => [resolve(here, name), name]));
  const lines = document.text.split("\n");
  /** Where the document speaks of each file beside it, once an error of that file asked. */
  const spoken = new Map<string, Range>();
  const diagnostics: Diagnostic[] = [];
  const rest = printed.filter(({ text }) => {
    const m = diagnostics.length < MAX_DRAWN ? GNU.exec(text.trimEnd()) : null;
    if (!m) return true;
    const [, path = "", line, column, word, said = ""] = m;
    const message = placeless(said, here);
    const severity = word === undefined ? 1 : SEVERITY[word as keyof typeof SEVERITY];
    const at = resolve(here, path);
    const name = beside.get(at);
    if (at === join(here, file))
      diagnostics.push({
        range: rangeAt(
          lines,
          Math.max(0, Number(line) - 1),
          column === undefined ? undefined : Math.max(0, Number(column) - 1),
          unit,
        ),
        severity,
        message,
        source: "exec",
      });
    else if (name !== undefined && severity <= 2) {
      const range = spoken.get(name) ?? rangeOf(name, document);
      spoken.set(name, range);
      diagnostics.push({
        range,
        severity,
        message: `${[name, line, column].filter((part) => part !== undefined).join(":")}: ${message}`,
        source: "exec",
      });
    } else return true;
    return false;
  });
  return { diagnostics, rest: rest.some(({ text }) => text.trim() !== "") ? rest : [] };
}

type Stream = "stdout" | "stderr";

/** What a step printed, in the order in which it came: whole lines, but for the last of each stream. */
class Printed {
  readonly lines: Line[] = [];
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
  const { check } = config;
  if (worker.serves.includes("lsp") !== (check !== undefined))
    throw new Error(
      check === undefined
        ? `worker ${workerId} serves \`lsp\`: name the step that checks the code (--check <step>), or leave \`lsp\` out of \`serves\``
        : `worker ${workerId}: --check ${check} needs \`lsp\` in the worker's \`serves\`, or nobody asks for the errors`,
    );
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

  /** Does `work` in a directory of its own, which holds the document and the files beside it. */
  async function inDirectory<T>(
    prefix: string,
    document: TextDocument,
    work: (here: string) => Promise<T>,
  ): Promise<T> {
    const here = await directories.make(prefix);
    try {
      const { file } = config;
      if (document.files.some(({ name }) => resolve(here, name) === join(here, file)))
        throw new Error(`${file}: a file beside the code has the name that the code is saved as`);
      for (const { name, text } of [...document.files, { name: file, text: document.text }])
        await save(here, name, text);
      return await work(here);
    } finally {
      directories.remove(here);
    }
  }

  /** The steps that a run of `output` is. */
  const stepsOf = ({ id }: OutputDecl): ExecStep[] => {
    const stop = config.steps.findIndex((s) => s.name === id);
    return stop < 0 ? config.steps : config.steps.slice(0, stop + 1);
  };
  for (const output of outputs)
    for (const { name, shows = [] } of stepsOf(output))
      for (const pattern of shows) {
        const kind = PICTURES[extname(pattern)] as string;
        if (!output.kinds.includes(kind))
          throw new Error(
            `the step ${name} shows ${pattern}: the output ${output.id} has to name ${kind} in its \`kinds\``,
          );
      }

  /** Runs the output's steps; `compiled` is called once those that a check does too are done. */
  async function steps(
    output: OutputDecl,
    ctx: ProduceContext,
    here: string,
    compiled: () => void,
  ) {
    const wanted = stepsOf(output);
    const pictures = new Pictures([
      ...ctx.document.files,
      { name: config.file, text: ctx.document.text },
    ]);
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
      if (step.diagnostics) {
        const { file } = config;
        const read = { here, file, unit: step.diagnostics };
        const { diagnostics, rest } = readDiagnostics(printed.lines, ctx.document, read);
        found.push(...diagnostics);
        for (const { stream, text } of rest) ctx.print(stream, text);
      }
      if (step.shows && !over && !ctx.signal.aborted)
        await pictures.show(here, step.shows, (item) => ctx.emit([item]));
      if (over) ctx.print("stderr", `\n[output stopped: over ${limit} bytes]\n`);
      else if (signal !== null)
        ctx.emit([{ kind: "text/plain", data: `${step.name}: ended by ${signal}\n` }]);
      else if (code !== 0)
        ctx.emit([{ kind: "text/plain", data: `${step.name}: exit status ${code}\n` }]);
      if (over || code !== 0) {
        status = "error";
        break;
      }
      if (step.name === check) compiled();
    }
    if (found.length > 0)
      ctx.emit([
        { id: "diagnostics", kind: "application/vnd.playground.diagnostics+json", data: found },
      ]);
    return status;
  }

  /** How long a check may take, in ms: as long as a run of the output named as its step, else of the longest. */
  const patience = (() => {
    const all = manifest.value.outputs;
    const own = all.filter(({ id }) => id === check);
    const times = (own.length > 0 ? own : all).map((o) => defaultTimeout(o, "run"));
    return times.length > 0 ? Math.max(...times) : LONGEST_CHECK_MS;
  })();

  /**
   * What the steps up to `check` say of the document. An error that names no place is said on the first line
   * of the reader's code; what is no word on the code (the program is missing, or takes too long) is thrown.
   * An abort of `stop` ends it, and is thrown.
   */
  async function checks(document: TextDocument, stop: AbortSignal): Promise<Diagnostic[]> {
    return inDirectory("check-", document, async (here) => {
      const late = AbortSignal.timeout(patience);
      const room = { left: limit };
      const found: Diagnostic[] = [];
      for (const step of config.steps.slice(
        0,
        config.steps.findIndex((s) => s.name === check) + 1,
      )) {
        const printed = new Printed();
        const { code, signal, over } = await run(argvOf(step), {
          cwd: here,
          env: envOf(here),
          stdin: undefined,
          signal: AbortSignal.any([stop, late]),
          room,
          say(stream, text) {
            printed.add(stream, text);
            return true;
          },
        });
        stop.throwIfAborted();
        if (late.aborted) throw new Error(`${step.name} did not end within ${patience / 1000} s`);
        printed.end();
        let { lines } = printed;
        if (step.diagnostics) {
          const { file } = config;
          const read = readDiagnostics(lines, document, { here, file, unit: step.diagnostics });
          found.push(...read.diagnostics);
          lines = read.rest;
        }
        if (code === 0 && !over) continue;
        if (found.some(({ severity }) => severity === 1)) break;
        if (over) throw new Error(`${step.name} printed more than ${limit} bytes`);
        if (signal !== null) throw new Error(`${step.name} was ended by ${signal}`);
        const said = placeless(lines.map(({ text }) => text).join(""), here).trim();
        const message = said.slice(0, MAX_SAID) || `${step.name}: exit status ${code}`;
        found.push({ range: firstLineOf(document), severity: 1, message, source: "exec" });
        break;
      }
      return found;
    });
  }

  /** A check that waits, or is under way. */
  interface Check {
    document: TextDocument;
    asked: AbortSignal;
    /** Its text is another than the document was opened with: somebody types there. */
    changed: boolean;
    settle(found: Promise<Diagnostic[]>): void;
  }
  const waiting: Check[] = [];
  const seen = new Set<string>();
  /** Ends the check under way, which begins again later. */
  let underWay: AbortController | undefined;
  /** How many runs still do what a check does. */
  let compiling = 0;

  /**
   * Begins the next check. One at a time: a page may open twenty documents at once, and a compiler for each
   * fills the jail. For the same reason none goes beside a run that compiles, whose reader waits.
   */
  function next(): void {
    if (underWay || compiling > 0) return;
    const [first] = waiting.splice(
      Math.max(
        0,
        waiting.findIndex((c) => c.changed),
      ),
      1,
    );
    if (!first) return;
    const { document, asked, settle } = first;
    const mine = new AbortController();
    underWay = mine;
    const stop = AbortSignal.any([asked, mine.signal, ...(ended ? [ended] : [])]);
    const found = asked.aborted ? Promise.reject(asked.reason) : checks(document, stop);
    void found
      .then(
        () => settle(found),
        () => {
          // A run came first.
          if (mine.signal.aborted && !asked.aborted && !ended?.aborted) waiting.unshift(first);
          else settle(found);
        },
      )
      .then(() => {
        underWay = undefined;
        next();
      });
  }

  const diagnose = (document: TextDocument, asked: AbortSignal): Promise<Diagnostic[]> =>
    new Promise((settle) => {
      const { uri } = document;
      waiting.push({ document, asked, changed: seen.has(uri), settle });
      seen.add(uri);
      next();
    });

  /** A run of `output`. Until it has compiled, no check goes: one that is under way begins again after it. */
  async function produce(output: OutputDecl, ctx: ProduceContext): Promise<Status> {
    compiling++;
    underWay?.abort();
    let done = false;
    const compiled = () => {
      if (done) return;
      done = true;
      compiling--;
      next();
    };
    try {
      return await inDirectory("run-", ctx.document, (here) => steps(output, ctx, here, compiled));
    } finally {
      compiled();
    }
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
    ...(check === undefined ? {} : { diagnose, diagnoseAfter: CHECK_AFTER_MS }),
    produce: Object.fromEntries(
      outputs.map((o) => [o.id, (ctx: ProduceContext) => produce(o, ctx)]),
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
