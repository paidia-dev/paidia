/**
 * The harness for a site's cells and exercises (docs/plan.md D60): runs them
 * on a built language package under Node.js, in every worker variant, with
 * the package's own workers (the conformance kit's host), or with every worker
 * through a remote (`remote`, as the kit's), and reports what fails.
 *
 *   paidia exercises <package-dir> <dir> [--engines <dir> | --remote <url>]
 *
 * Under `<dir>`, a file with one of the package's extensions is a **cell**:
 * its `run` outputs must end with status `ok` and show no error or warning.
 * A directory holding `template`, `solution` and `tests` files (and
 * optionally `setup` and `prelude`; each named by its role, with the
 * package's extension) is an **exercise**. The mode says what is checked,
 * and is never guessed from a file that is missing:
 *
 *   - `tests` (default): the template, with the tests, must compile (the
 *     `check` output answers `ok`) and fail every verdict; the solution
 *     must pass every verdict. A `tests` file is required.
 *   - `gaps`: the template must run (its `run` outputs end with status
 *     `ok`), and the solution must run clean, as a cell does. No tests file.
 *
 * The document is composed as the host does (`composeChain`: setup and
 * prelude first, each closed by the manifest's terminator), `firstLine` says
 * where the code starts, and the tests go in `context` as a file of role
 * `tests`.
 *
 * A cell or an exercise may build on other cells (D92, the page's `depends-on`):
 * a file `<cell file>.depends-on` beside a cell, or `depends-on` in an exercise's
 * directory, lists the cells (paths under `<dir>`, separated by white space)
 * whose documents come before its own, in dependency order, each once, as the
 * host composes them. A cycle or a path that is no cell is a failed check.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client, Router } from "../kernel/node.ts";
import { composeChain, dependencyOrder } from "../data/chain.ts";
import type { DocumentParts } from "../data/prefix.ts";
import {
  applyItems,
  checkItem,
  formatIssues,
  type Item,
  type Manifest,
  manifestSchema,
  METHODS,
  type OutputDecl,
  PAGE_KINDS,
  type ProduceResult,
  sha256Hex,
  validate,
  type Variant,
} from "../protocol/index.ts";
import { hasProbe } from "./findings.ts";
import type { Finding } from "../protocol/finding.ts";
import { type NodeWorker, startNodeWorker } from "./node-host.ts";
import { type RemoteOptions, startRemoteWorker } from "./remote-host.ts";

export type { RemoteOptions };

export type ExerciseMode = "tests" | "gaps";

export interface ExerciseOptions {
  /** The output that answers an exercise's tests (default `check`). */
  checkOutput?: string;
  /** What an exercise checks (default `tests`). */
  mode?: ExerciseMode;
  /** Per-request patience, ms (default 120 s). */
  patienceMs?: number;
  /**
   * Run every worker through a remote (docs/protocol.md §8) instead of in this process: what
   * `paidia exercises --engines` and `--remote` set. A worker with no browser variant runs only so.
   */
  remote?: RemoteOptions;
}

/** A worker of a session: what the router routes by, and how it starts. */
interface Started {
  id: string;
  serves: Manifest["workers"][number]["serves"];
  start(): NodeWorker;
}

/** What `<dir>` holds: cells (files) and exercises (directories), by path under `<dir>`. */
export interface Found {
  cells: string[];
  exercises: { path: string; files: Record<string, string | undefined> }[];
}

const ROLES = ["setup", "prelude", "template", "solution", "tests"] as const;
type Role = (typeof ROLES)[number];

/** The role a file name plays in an exercise, if any: `template.ml` is `template`. */
function roleOf(name: string, extensions: string[]): Role | undefined {
  const ext = extensions.find((e) => name.endsWith(e));
  if (ext === undefined) return undefined;
  return ROLES.find((r) => r === name.slice(0, -ext.length));
}

/** The cells and exercises under `dir`, each sorted by path. */
export async function discover(dir: string, extensions: string[]): Promise<Found> {
  const found: Found = { cells: [], exercises: [] };
  const walk = async (path: string): Promise<void> => {
    const entries = await readdir(join(dir, path), { withFileTypes: true });
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    const roles: Record<string, string | undefined> = {};
    for (const name of files) {
      const role = roleOf(name, extensions);
      if (role && ["template", "solution", "tests"].includes(role)) roles[role] = name;
    }
    if (Object.keys(roles).length > 0) {
      for (const name of files) {
        const role = roleOf(name, extensions);
        if (role) roles[role] = name;
      }
      found.exercises.push({ path: path || ".", files: roles });
      return; // everything inside an exercise belongs to it
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const sub = path ? join(path, entry.name) : entry.name;
      if (entry.isDirectory()) await walk(sub);
      else if (entry.isFile() && extensions.some((e) => entry.name.endsWith(e)))
        found.cells.push(sub);
    }
  };
  await walk("");
  return found;
}

// --- Cells that build on cells (D92)

/** The cell files a cell or an exercise lists in its `depends-on` file (none without one). */
async function dependsListed(src: string, file: string): Promise<string[]> {
  const text = await readFile(join(src, file), "utf8").catch(() => "");
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => join(p));
}

/**
 * The documents `root`'s dependencies contribute, in order: each cell's parts
 * (a cell file has only code). A string is why they cannot be ordered.
 */
async function usedParts(
  src: string,
  cells: readonly string[],
  listed: ReadonlyMap<string, string[]>,
  root: string[],
): Promise<DocumentParts[] | string> {
  interface Node {
    path: string;
  }
  const nodes = new Map(cells.map((path): [string, Node] => [path, { path }]));
  const top: Node = { path: "this one" };
  const result = dependencyOrder<Node>(
    top,
    (node) => (node === top ? root : (listed.get(node.path) ?? [])).map((p) => nodes.get(p) ?? p),
    { name: (node) => node.path },
  );
  if ("failure" in result) return result.failure.message;
  return Promise.all(
    result.order.slice(0, -1).map(async (node) => ({
      code: await readFile(join(src, node.path), "utf8"),
    })),
  );
}

// --- The verdicts on what the package answered ------------------------------

/** What a package answered a run with: the `judge*` functions read it. */
export interface Answer {
  status: string;
  items: Item[];
}

type Verdict = { name: string; ok: boolean; message?: string };
type Diagnostic = { severity?: number; message: string };

const verdictsOf = (items: Item[]): Verdict[] =>
  applyItems([], items)
    .filter((i) => i.kind === "application/vnd.playground.verdicts+json")
    .flatMap((i) => i.data as Verdict[]);

/** Error (1) and warning (2) diagnostics: LSP's severities. */
const problemsOf = (items: Item[], worst = 2): string[] =>
  applyItems([], items)
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap((i) => i.data as Diagnostic[])
    .filter((d) => (d.severity ?? 1) <= worst)
    .map((d) => d.message);

const quote = (messages: string[]) =>
  messages
    .slice(0, 3)
    .map((m) => JSON.stringify(m))
    .join("; ");

/** Why a cell's answer is not clean, or undefined. */
export function judgeCell(answer: Answer): string | undefined {
  const problems = problemsOf(answer.items);
  if (answer.status !== "ok")
    return `status ${answer.status}${problems.length ? `: ${quote(problems)}` : ""}`;
  if (problems.length > 0) return `${problems.length} error or warning items: ${quote(problems)}`;
  return undefined;
}

/** Why a template's answer is not "compiles, and every check fails", or undefined. */
export function judgeTemplate(answer: Answer): string | undefined {
  const errors = problemsOf(answer.items, 1);
  if (answer.status !== "ok")
    return `does not compile (status ${answer.status})${errors.length ? `: ${quote(errors)}` : ""}`;
  const verdicts = verdictsOf(answer.items);
  if (verdicts.length === 0) return "the tests gave no verdict";
  const passing = verdicts.filter((v) => v.ok).map((v) => v.name);
  if (passing.length > 0) return `passes ${passing.length} checks it must fail: ${quote(passing)}`;
  return undefined;
}

/** Why a gap exercise's template does not run, or undefined: it may warn, and its gaps fail. */
export function judgeGapTemplate(answer: Answer): string | undefined {
  if (answer.status === "ok") return undefined;
  const errors = problemsOf(answer.items, 1);
  return `does not run (status ${answer.status})${errors.length ? `: ${quote(errors)}` : ""}`;
}

/** Why a solution's answer is not "every check passes", or undefined. */
export function judgeSolution(answer: Answer): string | undefined {
  const errors = problemsOf(answer.items, 1);
  const verdicts = verdictsOf(answer.items);
  const failing = verdicts.filter((v) => !v.ok);
  if (failing.length > 0)
    return `fails ${failing.length} of ${verdicts.length} checks: ${quote(failing.map((v) => (v.message ? `${v.name} (${v.message})` : v.name)))}`;
  if (answer.status !== "ok")
    return `status ${answer.status}${errors.length ? `: ${quote(errors)}` : ""}`;
  if (verdicts.length === 0) return "the tests gave no verdict";
  return undefined;
}

// --- One variant's session --------------------------------------------------

class Session {
  readonly client: Client;
  readonly #workers: NodeWorker[];
  readonly #router: Router;
  readonly #streamed = new Map<string | number, Item[]>();
  readonly #manifest: Manifest;
  readonly #patience: number;
  #n = 0;

  private constructor(manifest: Manifest, workers: NodeWorker[], router: Router, patience: number) {
    this.#manifest = manifest;
    this.#workers = workers;
    this.#router = router;
    this.#patience = patience;
    this.client = new Client(router);
    this.client.onNotification(METHODS.items, (p) => {
      const { request, items } = p as { request?: string | number; items?: unknown[] };
      if (request === undefined) return;
      const list = this.#streamed.get(request) ?? [];
      for (const raw of items ?? []) {
        const item = checkItem(raw);
        if (typeof item !== "string") list.push(item);
      }
      this.#streamed.set(request, list);
    });
  }

  static async start(manifest: Manifest, variants: Started[], patience: number): Promise<Session> {
    const workers = variants.map((v) => v.start());
    try {
      await Promise.all(workers.map((w) => w.ready));
    } catch (error) {
      await Promise.all(workers.map((w) => w.terminate()));
      throw error;
    }
    const router = new Router(
      variants.map((v, i) => ({
        id: v.id,
        serves: v.serves,
        channel: (workers[i] as NodeWorker).channel,
      })),
    );
    const session = new Session(manifest, workers, router, patience);
    try {
      await session.client.request(
        "initialize",
        {
          processId: null,
          rootUri: null,
          capabilities: { experimental: { playground: { version: 1, kinds: [...PAGE_KINDS] } } },
        },
        { timeoutMs: patience },
      ).result;
    } catch (error) {
      await session.close();
      throw error;
    }
    session.client.notify("initialized", {});
    return session;
  }

  /** Opens `text` as a document and asks `output` for it. */
  async produce(
    output: OutputDecl,
    text: string,
    hidden: { firstLine?: number; context?: { name: string; text: string; role: "tests" }[] } = {},
  ): Promise<Answer> {
    const uri = `playground:///exercises/${++this.#n}${this.#manifest.extensions[0] ?? ""}`;
    this.client.notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: this.#manifest.languageId ?? this.#manifest.id,
        version: 1,
        text,
      },
    });
    try {
      const lines = text.split("\n");
      const range = {
        start: { line: 0, character: 0 },
        end: { line: lines.length - 1, character: (lines.at(-1) ?? "").length },
      };
      const pending = this.client.request<ProduceResult>(
        METHODS.produce,
        {
          output: output.id,
          textDocument: { uri },
          trigger: output.triggers[0] ?? "run",
          ...(output.needs ? { range } : {}),
          ...(hidden.firstLine ? { firstLine: hidden.firstLine } : {}),
          ...(hidden.context ? { context: hidden.context } : {}),
        },
        { timeoutMs: this.#patience },
      );
      const result = await pending.result;
      const items = [...(this.#streamed.get(pending.id) ?? [])];
      this.#streamed.delete(pending.id);
      for (const raw of result.items ?? []) {
        const item = checkItem(raw);
        if (typeof item !== "string") items.push(item);
      }
      return { status: result.status, items };
    } finally {
      this.client.notify("textDocument/didClose", { textDocument: { uri } });
    }
  }

  async close(): Promise<void> {
    this.client.close();
    this.#router.close();
    await Promise.all(this.#workers.map((w) => w.terminate()));
  }
}

// --- The harness ------------------------------------------------------------

/**
 * Every cell and exercise under `src` on the package in `dir`, in each worker
 * variant (variant i of every worker, the last if a worker has fewer, as the
 * conformance kit chooses). A variant the running Node.js lacks a probe for is
 * skipped, with a note; a package none of whose variants runs here is a failed check.
 */
export async function checkExercises(
  dir: string,
  src: string,
  options: ExerciseOptions = {},
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const note = (check: string, ok: boolean, message?: string) =>
    findings.push(message === undefined ? { check, ok } : { check, ok, message });

  const parsed = validate(
    manifestSchema,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
  );
  if (!parsed.ok) return [{ check: "manifest", ok: false, message: formatIssues(parsed.issues) }];
  const manifest = parsed.value;
  const checkId = options.checkOutput ?? "check";
  const mode = options.mode ?? "tests";
  const runOutputs = manifest.outputs.filter((o) => o.triggers.includes("run"));
  const checkOutput = manifest.outputs.find((o) => o.id === checkId);
  const found = await discover(src, manifest.extensions);
  if (found.cells.length + found.exercises.length === 0) {
    return [
      {
        check: "discovery",
        ok: false,
        message: `no cell (${manifest.extensions.join(", ")}) or exercise under ${src}`,
      },
    ];
  }
  if (found.exercises.length > 0 && mode === "tests" && !checkOutput)
    note("package", false, `it has no output ${checkId}, which exercises need`);
  if (
    (found.cells.length > 0 || (found.exercises.length > 0 && mode === "gaps")) &&
    runOutputs.length === 0
  )
    note(
      "package",
      false,
      `it has no output that runs on Run, which ${found.cells.length > 0 ? "cells" : "gap exercises"} need`,
    );

  const text = (path: string) => readFile(join(src, path), "utf8");
  // What each cell lists in its `depends-on` file (D92).
  const listed = new Map<string, string[]>();
  for (const cell of found.cells) listed.set(cell, await dependsListed(src, `${cell}.depends-on`));
  // A worker with no browser variant runs on a remote only (D99): through one, or not at all.
  const local = manifest.workers.filter((w) => w.variants.length > 0);
  const count = options.remote
    ? 1
    : local.some((w) => w.serves.includes("outputs"))
      ? Math.max(...local.map((w) => w.variants.length))
      : 0;
  const build = options.remote
    ? await sha256Hex(await readFile(join(dir, "manifest.json")))
    : undefined;
  let ran = false;
  /** The features this Node.js lacks, of the variants it skipped. */
  const lacking = new Set<string>();
  for (let i = 0; i < count; i++) {
    let label: string;
    let chosen: Started[];
    if (options.remote) {
      const target = options.remote;
      label = "remote";
      chosen = manifest.workers.map((w) => ({
        id: w.id,
        serves: w.serves,
        start: () =>
          startRemoteWorker(target, {
            package: manifest.id,
            build: build as string,
            worker: w.id,
          }),
      }));
    } else {
      const variants = local.map((w) => ({
        id: w.id,
        serves: w.serves,
        variant: w.variants[Math.min(i, w.variants.length - 1)] as Variant,
      }));
      label = variants.map((c) => `${c.id}:${c.variant.runtime}`).join("+");
      const missing = variants.flatMap((c) => (c.variant.probes ?? []).filter((p) => !hasProbe(p)));
      if (missing.length > 0) {
        note(`variant ${label}`, true, `skipped: this Node.js lacks ${missing.join(", ")}`);
        for (const probe of missing) lacking.add(probe);
        continue;
      }
      chosen = variants.map((v) => ({ ...v, start: () => startNodeWorker(dir, v.variant) }));
    }
    let session: Session;
    try {
      session = await Session.start(manifest, chosen, options.patienceMs ?? 120_000);
    } catch (error) {
      note(`${label}: start`, false, String(error));
      continue;
    }
    const attempt = async (
      check: string,
      run: () => Promise<string | undefined>,
    ): Promise<void> => {
      ran = true;
      try {
        const why = await run();
        note(check, why === undefined, why);
      } catch (error) {
        note(check, false, String(error));
      }
    };
    try {
      for (const cell of found.cells) {
        await attempt(`${label}: cell ${cell}`, async () => {
          const code = await text(cell);
          const uses = await usedParts(src, found.cells, listed, listed.get(cell) ?? []);
          if (typeof uses === "string") return uses;
          const doc = composeChain([...uses, { code }], manifest);
          for (const output of runOutputs) {
            const why = judgeCell(
              await session.produce(output, doc.text, { firstLine: doc.firstLine }),
            );
            if (why) return runOutputs.length > 1 ? `${output.id}: ${why}` : why;
          }
          return undefined;
        });
      }
      for (const exercise of found.exercises) {
        const read = async (role: Role) => {
          const name = exercise.files[role];
          return name === undefined ? undefined : text(join(exercise.path, name));
        };
        const needed =
          mode === "gaps"
            ? (["template", "solution"] as const)
            : (["template", "solution", "tests"] as const);
        const absent = needed.filter((r) => exercise.files[r] === undefined);
        if (absent.length > 0) {
          note(
            `${label}: exercise ${exercise.path}`,
            false,
            `no ${absent.join(", ")} file (${manifest.extensions[0]}), which mode ${mode} needs`,
          );
          continue;
        }
        if (mode === "tests" && !checkOutput) continue;
        const [setup, prelude, template, solution, tests] = await Promise.all(ROLES.map(read));
        const uses = await usedParts(
          src,
          found.cells,
          listed,
          await dependsListed(src, join(exercise.path, "depends-on")),
        );
        if (typeof uses === "string") {
          note(`${label}: exercise ${exercise.path}`, false, uses);
          continue;
        }
        const documentOf = (code: string) =>
          composeChain([...uses, { setup, prelude, code }], manifest);
        const run = async (code: string, output: OutputDecl, withTests: boolean) => {
          const doc = documentOf(code);
          return session.produce(output, doc.text, {
            firstLine: doc.firstLine,
            ...(withTests && tests !== undefined
              ? {
                  context: [
                    {
                      name: `tests${manifest.extensions[0] ?? ""}`,
                      text: tests,
                      role: "tests" as const,
                    },
                  ],
                }
              : {}),
          });
        };
        if (mode === "gaps") {
          await attempt(`${label}: exercise ${exercise.path}: template`, async () => {
            for (const output of runOutputs) {
              const why = judgeGapTemplate(await run(template as string, output, false));
              if (why) return runOutputs.length > 1 ? `${output.id}: ${why}` : why;
            }
            return undefined;
          });
          await attempt(`${label}: exercise ${exercise.path}: solution`, async () => {
            for (const output of runOutputs) {
              const why = judgeCell(await run(solution as string, output, false));
              if (why) return runOutputs.length > 1 ? `${output.id}: ${why}` : why;
            }
            return undefined;
          });
          continue;
        }
        await attempt(`${label}: exercise ${exercise.path}: template`, async () =>
          judgeTemplate(await run(template as string, checkOutput as OutputDecl, true)),
        );
        await attempt(`${label}: exercise ${exercise.path}: solution`, async () =>
          judgeSolution(await run(solution as string, checkOutput as OutputDecl, true)),
        );
      }
    } finally {
      await session.close();
    }
  }
  if (!ran && findings.every((f) => f.ok))
    note(
      "variants",
      false,
      lacking.size > 0
        ? `no cell or exercise ran: every browser variant needs a feature this Node.js lacks (${[...lacking].join(", ")})`
        : "no cell or exercise ran: Run's worker has no browser variant. `--engines <dir>` or `--remote <url>` runs them through a remote",
    );
  return findings;
}
