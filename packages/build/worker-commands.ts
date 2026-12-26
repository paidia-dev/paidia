// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The rows of `paidia worker world|exec|lsp` (./cli-table.ts): what a remote starts for a
 * package's worker (docs/plan.md D71, D99). The `paidia` command holds them, and so do the two
 * programs a jail runs in its place, `conformance/world-cli.ts` and `native-cli.ts`, whose closures
 * hold this file, the table's, and the module each row loads when it runs.
 */
import { type Command, command, UsageError } from "./cli-table.ts";

/** The package directory and the worker, the first two positionals of every row. */
function target(positionals: readonly string[], name: string): [string, string] {
  const [dir, worker] = positionals;
  if (!dir || !worker) throw new UsageError(`${name} needs a package directory and a worker`);
  return [dir, worker];
}

export const WORKER_WORLD = command({
  name: "worker world",
  summary: "Runs a package's browser worker under Node, on stdin and stdout.",
  args: ["<package-dir> <worker>"],
  details:
    "The worker's browser variant under Node, JSON-RPC with LSP framing on stdin and stdout: what a\nremote starts for a hosted worker.",
  options: {},
  async run({ positionals }) {
    const [dir, worker] = target(positionals, "worker world");
    const { runWorld } = await import("../conformance/world-host.ts");
    return runWorld(dir, worker, {
      stdin: process.stdin,
      stdout: process.stdout,
      stderr: process.stderr,
    });
  },
});

export const WORKER_EXEC = command({
  name: "worker exec",
  summary: "Runs the reader's code as native programs, on a remote.",
  args: ["<package-dir> <worker>"],
  details:
    "A worker that runs the document natively, on a remote: each step is a command run in a\nnew directory of the run's own, with the document saved as the file `--file` names and the files\nbeside it under their own names; its output becomes items. An output whose id is a step's name runs the steps up to that one, any other output runs\nthem all. The worker ends when its standard input does.",
  options: {
    file: {
      type: "string",
      value: "<name>",
      description: "The name the document is saved as: letters, digits, dots and dashes, no path.",
    },
    step: {
      type: "string",
      multiple: true,
      value: "<name>=<json argv>",
      description:
        'A step, in order: its name and its command as a JSON array of strings (`build=["cc","{file}"]`); `{file}` stands for the saved document.',
    },
    diagnostics: {
      type: "string",
      multiple: true,
      value: "<step>[=utf-8|utf-16]",
      description:
        "Show that step's `file:line:column: severity: message` lines as diagnostics on the document. Its columns count bytes (`utf-8`, the default) or UTF-16 units.",
    },
    shows: {
      type: "string",
      multiple: true,
      value: "<step>=<json names>",
      description:
        'Show the pictures that a step leaves in its directory, after its output: `run=["*.svg"]`, where `*` is any characters. SVG, PNG, JPEG and WebP; the output names their kinds in `kinds`.',
    },
    check: {
      type: "string",
      value: "<step>",
      description:
        "Run the steps up to this one when the reader pauses, and show their diagnostics: for a worker that serves `lsp`. The step must not run the reader's program.",
    },
    "max-output": {
      type: "string",
      value: "<bytes>",
      description: "What a run may print in all before it is stopped (default 262144).",
    },
  },
  async run({ positionals, values }) {
    const [dir, worker] = target(positionals, "worker exec");
    const { execConfig, runExec } = await import("./native-exec.ts");
    return runExec(dir, worker, execConfig(values));
  },
});

export const WORKER_LSP = command({
  name: "worker lsp",
  summary: "Runs a native language server behind the wire, on a remote.",
  args: ["<package-dir> <worker> -- <server command…>"],
  details:
    "A native language server behind the wire: the host's documents become files in the working\ndirectory and their URIs are rewritten both ways. A request that names a place outside that\ndirectory gets an error, and the server goes on.",
  options: {
    root: {
      type: "string",
      value: "<dir>",
      description: "The working directory (default `$PAIDIA_WORK`, else the current one).",
    },
  },
  async run({ positionals, values, tokens }) {
    // What follows `--` is the server's command line.
    const end = tokens.find((t) => t.kind === "option-terminator");
    const before =
      end === undefined
        ? positionals.length
        : tokens.filter((t) => t.kind === "positional" && t.index < end.index).length;
    target(positionals.slice(0, before), "worker lsp");
    const [file, ...argv] = positionals.slice(before);
    if (end === undefined || before !== 2 || file === undefined)
      throw new UsageError(
        "worker lsp needs a package directory, a worker, and the server's command after --",
      );
    const { runLsp } = await import("./native-lsp.ts");
    return runLsp({ file, argv, ...(values.root ? { root: values.root } : {}) });
  },
});

/** The three rows, in the order of their names. */
export const WORKER_COMMANDS: readonly Command[] = [WORKER_EXEC, WORKER_LSP, WORKER_WORLD];
