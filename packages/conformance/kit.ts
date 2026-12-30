/**
 * The conformance kit (docs/plan.md D20, docs/protocol.md): checks a built
 * language package as a host will use it, in every variant, under Node.js.
 *
 *   1. the manifest against its schema;
 *   2. every file: present, its size and sha256 as listed (a file in parts: each
 *      part, and the parts joined; an encoded file: its decoded size too);
 *      The grammar's `markup.*` scopes are warned of: a theme gives them
 *      prose styles (strings, italics), which code rarely wants.
 *   3. initialize, and the playground capability equal to the manifest's outputs;
 *   4. diagnostics, hover (matched against its plain text), completion, inlay
 *      hints, signature help, definition and word completion, for the
 *      probes the package names;
 *   5. every output on every example, once for each trigger it declares, with
 *      the example's hidden parts composed as a host composes them
 *      (`composeDocument`, with its files, `firstLine` and tests); every item valid
 *      for its kind; what they print (`itemsToText`) equal to the example's
 *      `expected`: one file for all that Run gives, in order, or a file per
 *      output; each with the
 *      status the example declares (default ok);
 *      Given `invalid`, each `change` output also answers a document it cannot be
 *      produced from with status `error` and its reason (docs/protocol.md §5.2);
 *      a text that came with the run, or by a change with a range to a worker that asked for
 *      those, gives the same as one that was opened (`checks/files.ts`, `checks/changes.ts`);
 *   6. Stop: an answer (or RequestCancelled) soon after a cancel, and then the first example
 *      runs again, or else a worker the host would restart, which is said, not failed; the
 *      same of a program that prints and has no end, given as `endless` (D186);
 *   7. no request outside the package's files, ever;
 *   8. outputs alone (D113): a package with a worker that does not serve `outputs` starts only
 *      the workers that do, as the host does for Run with no language server, and its first
 *      example's outputs answer as with every worker;
 *   9. stepping (D95): a package that declares `steps`, `checking`, `inspect` or `viewRange`
 *      steps, says what it checks and gives a tag's detail as the protocol says, the tag found on
 *      any example and at any line's end (`checks/steps.ts`);
 *  10. runs at the same time (D183): two runs, a run beside another output, a button or a line of
 *      input, and a run beside one that is stopped each give what they give alone
 *      (`checks/together.ts`);
 *  11. an output that answers a page's tests (D193): each example passes its own, no code at all
 *      does not, and without tests there is no verdict (`checks/tests.ts`);
 *  12. no worker ends by itself: what only it answers fails at once, with its words, and so does a
 *      check of its name; the other workers are checked on (`workers.ts`).
 *
 * `Probes` the Node.js running it lacks skip that variant, with a note.
 * With `update`, the expected files are written instead of compared.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type Box, shareOf } from "../data/areas.ts";
import { oneLine } from "../data/one-line.ts";
import { bytesOf } from "../data/base64.ts";
import { fileName } from "../data/file-name.ts";
import { parseFormula } from "../data/formula.ts";
import { imageSize, isImage } from "../data/images.ts";
import { svgSize } from "../data/svg-title.ts";
import { strayTitles } from "../data/titles.ts";
import { readWav } from "../protocol/wav.ts";
import { translate } from "../core/highlight-translate.ts";
import { type Grammar, Highlighter } from "../core/highlight.ts";
import { clientCapabilities } from "../core/queries/client.ts";
import { sampleText, verifyCompiled } from "../build/grammar-compile.ts";
import { Client, RpcError, Timeout } from "../kernel/node.ts";
import {
  abbreviationsFile,
  CHECKER_FAILED,
  checkItem,
  checkRemoteSpec,
  CloseCodes,
  defaultTimeout,
  distinctBytes,
  type Diagnostic,
  type DocumentContext,
  ErrorCodes,
  formatIssues,
  hashedFiles,
  inputOf,
  type Id,
  type Item,
  type KindData,
  l10nFile,
  TRACE_KIND,
  itemsToText,
  type Manifest,
  manifestSchema,
  checkingParams,
  declaredFeatures,
  METHOD,
  NO_CONTEXT,
  notification,
  type OutputDecl,
  CANVAS_KIND,
  type OutputParam,
  type ParamValue,
  settingsOf,
  type Position,
  type RemoteSpec,
  type Schema,
  type ProduceParams,
  type ProduceResult,
  REMOTE_PROTOCOL,
  remoteSpecSchema,
  serverCapability,
  sha256Hex,
  SOUND_KIND,
  streamedItems,
  TAKES,
  type Trigger,
  type Variant,
  validate,
  variantCount,
  variantsAt,
  workerFeatures,
  workersFor,
} from "../protocol/index.ts";
import { hasProbe, report } from "./findings.ts";
import type { Finding } from "../protocol/finding.ts";
import { member } from "../protocol/freeze.ts";
import { type NodeWorker, startNodeWorker } from "./node-host.ts";
import { CheckedDiagnostics, declaresChecking } from "./language.ts";
import { checkSession } from "./session.ts";
import {
  checkContext,
  checkFiles,
  checkReadsFiles,
  checkTextWay,
  type ContextProbe,
  contextProbe,
  exampleSent,
  OWN_TEXT,
  RANGED,
} from "./checks/files.ts";
import { type PieceLeftOut, withoutMiddle } from "./checks/changes.ts";
import { checkTests } from "./checks/tests.ts";
import { checkSteps } from "./checks/steps.ts";
import { type Alone, checkTogether, hearing, listener, rangeOf } from "./checks/together.ts";
import { array, number, object, optional, string } from "../protocol/schema.ts";
import {
  describeClose,
  probeClose,
  type RemoteOptions,
  remoteOptions,
  startRemoteWorker,
} from "./remote-host.ts";
import { unpacked } from "./stored.ts";
import { connect } from "./workers.ts";

export { type Finding, hasProbe, report };

/** Optional probes of editor features, from the package's own sources. */
export interface KitOptions {
  /** A document the server must report at least one diagnostic for. */
  diagnostic?: { text: string };
  /** A position whose hover must contain `contains`. */
  hover?: { text: string; line: number; character: number; contains: string };
  /** A position whose completion must include `label`. */
  completion?: { text: string; line: number; character: number; label: string };
  /**
   * Hints the server gives for `text` (over `range`, default the whole text):
   * one of their labels must contain `contains`.
   */
  inlayHints?: {
    text: string;
    range?: { start: Position; end: Position };
    contains: string;
  };
  /** A position inside a call: one signature's label must contain `contains`. */
  signatureHelp?: { text: string; line: number; character: number; contains: string };
  /**
   * A position on a name: the server must give a place. With `target`, the
   * first place starts on that line (and at that character, if given).
   */
  definition?: {
    text: string;
    line: number;
    character: number;
    target?: { line: number; character?: number };
  };
  /**
   * The manifest's `editor.wordChars` at work: at the position, after a word
   * with such characters, completion must include `label`, a word that has
   * one.
   */
  wordCompletion?: { text: string; line: number; character: number; label: string };
  /**
   * A directory to write the expected files into, in place of comparing
   * them: each `expected` file of the manifest, named
   * relative to its example's directory (`paidia check <package>
   * --update <examples-dir>`).
   */
  update?: string;
  /**
   * A document that no output can be produced from (it does not parse): every
   * output with the `change` trigger must answer it with status `error` and
   * items saying why (docs/protocol.md §5.2). What cannot be produced differs by
   * package, so the package names it.
   */
  invalid?: { text: string };
  /**
   * For a language whose server reads the files beside the code (docs/protocol.md §4.2, D179): code that uses
   * `files`, after its hidden `setup` and `prelude`. The server must report no error for it, and one
   * for the same code while the files are not there. The manifest says `readsFiles` (D237).
   */
  documentContext?: ContextProbe;
  /**
   * The lines the reader types for a program that asks while it runs (`playground/input`, D97):
   * the kit names the host feature `input`, answers each request with the next line, then with
   * the end of input, and fails a request whose params do not fit the row or that names no
   * running `produce`. A manifest that declares the feature in no variant fails, since a page
   * would give no line. Without it the kit names no host feature, and a worker reads `stdin`.
   */
  input?: readonly string[];
  /**
   * A program that prints, waits (for a timer, an `await`) and prints again, for the check of runs
   * at the same time (D183): the kit runs it twice at once. Without it the kit takes the example
   * that waits longest, and says so if none does.
   */
  waits?: { text: string };
  /**
   * A program that prints and has no end, for Stop (D186): the kit stops it once it printed. A worker
   * that ends it runs the first example next. One that computes on is restarted by a host, which
   * the kit says and does not fail.
   */
  endless?: { text: string };
  /** Per-request patience, ms; a package's own timeouts apply on top. */
  patienceMs?: number;
  /**
   * Run every worker through a remote (docs/protocol.md §8) instead of in a
   * local world: the remote chooses what runs. `paidia check --remote`
   * and `--engines` set it.
   */
  remote?: RemoteOptions;
}

export type { RemoteOptions };

const strict = <S extends Parameters<typeof object>[0]>(shape: S) =>
  object(shape, { strict: true });
const place = { text: string(), line: number({ integer: true, minimum: 0 }) };
const at = { ...place, character: number({ integer: true, minimum: 0 }) };
const position = strict({ line: at.line, character: at.character });

/** What `checkPackage` takes: every key `KitOptions` names, of its shape, and no other. */
export const kitOptions = strict({
  diagnostic: optional(strict({ text: string() })),
  hover: optional(strict({ ...at, contains: string() })),
  completion: optional(strict({ ...at, label: string() })),
  inlayHints: optional(
    strict({
      text: string(),
      range: optional(strict({ start: position, end: position })),
      contains: string(),
    }),
  ),
  signatureHelp: optional(strict({ ...at, contains: string() })),
  definition: optional(
    strict({
      ...at,
      target: optional(strict({ line: at.line, character: optional(at.character) })),
    }),
  ),
  wordCompletion: optional(strict({ ...at, label: string() })),
  update: optional(string()),
  invalid: optional(strict({ text: string() })),
  documentContext: optional(contextProbe),
  input: optional(array(string())),
  waits: optional(strict({ text: string() })),
  endless: optional(strict({ text: string() })),
  patienceMs: optional(number({ minimum: 0 })),
  remote: optional(remoteOptions),
});

/**
 * What is wrong with `options` as `KitOptions`: an unknown key (a misspelt probe) or a value of
 * the wrong shape, named by its path; `undefined` if nothing is. `checkPackage` throws it as a
 * `TypeError`, and `paidia check` exits 2 with it.
 */
export function kitOptionsProblem(options: unknown): string | undefined {
  const result = validate(kitOptions, options);
  return result.ok ? undefined : formatIssues(result.issues);
}

/**
 * Answers a worker's `playground/input` (D97) with the next of `lines`, then the end of input,
 * and reports a request whose params do not fit the row or that names no running `produce`.
 */
function answerInput(
  client: Client,
  lines: readonly string[],
  running: ReadonlySet<Id>,
  fail: (why: string) => void,
): void {
  let next = 0;
  client.onRequest(METHOD.input.name, (params) => {
    const checked = validate(METHOD.input.params, params);
    const why = !checked.ok
      ? formatIssues(checked.issues)
      : !running.has(checked.value.request)
        ? "request is not a running produce"
        : undefined;
    if (why !== undefined) {
      fail(`${METHOD.input.name}: ${why}`);
      throw new Error(why);
    }
    const line = lines[next++];
    return line === undefined ? { eof: true } : { text: line };
  });
}

/**
 * A hover's contents as the reader sees them, in plain text: the strings,
 * the `value` of Markdown and marked strings, without the fences around
 * code.
 */
export function hoverText(contents: unknown): string {
  if (typeof contents === "string") return contents.replace(/^```[^\n]*\n|\n?```[ \t]*$/gm, "");
  if (Array.isArray(contents)) return contents.map(hoverText).join("\n\n");
  if (typeof contents === "object" && contents !== null && "value" in contents)
    return hoverText((contents as { value: unknown }).value);
  return "";
}

/** Why a worker did not start, for the package's author: with its stack, which begins with the reason. */
const traceOf = (error: unknown): string =>
  (error instanceof Error && error.stack) || String(error);

/** The text of an inlay hint's label: a string, or the parts' values joined. */
const hintLabel = (label: unknown): string =>
  typeof label === "string"
    ? label
    : Array.isArray(label)
      ? label.map((p) => String((p as { value?: unknown }).value ?? "")).join("")
      : "";

/**
 * What a reader downloads at the start and what comes only when a program needs it (D189), for each
 * way to run that has lazy files; `undefined` for a package with none.
 */
function lazySizes(manifest: Manifest): string | undefined {
  const size = (bytes: number) =>
    bytes < 1e6 ? `${Math.ceil(bytes / 1e3)} kB` : `${(bytes / 1e6).toFixed(1)} MB`;
  const said = Array.from({ length: variantCount(manifest) }, (_, i) => {
    const { bytes, runBytes } = distinctBytes(variantsAt(manifest, i));
    return bytes === runBytes
      ? []
      : [`variant ${i}: ${size(runBytes)} at the start, lazy files of ${size(bytes - runBytes)}`];
  }).flat();
  return said.length > 0 ? said.join("; ") : undefined;
}

/** The scope names a grammar's rules give, anywhere in it. */
function scopesOf(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) for (const n of node) scopesOf(n, found);
  else if (typeof node === "object" && node !== null)
    for (const [key, value] of Object.entries(node)) {
      if ((key === "name" || key === "contentName") && typeof value === "string")
        for (const scope of value.split(/\s+/)) found.add(scope);
      else scopesOf(value, found);
    }
  return found;
}

/** What a picture shows, in the units of its areas (D268). */
function viewOf(item: Item): Box | undefined {
  if (!isImage(item)) return svgSize(String(item.data))?.view;
  const { base64, width, height } = item.data;
  const size = width && height ? { width, height } : imageSize(item.kind, base64);
  return size && [0, 0, size.width, size.height];
}

/**
 * What a host makes of an item that its author does not expect (docs/protocol.md §5.3), in words: an
 * address beside an image's file, which it ignores; a file's name, which it cleans; a formula it
 * refuses; a sound it cannot play, and a cue after its end; an area that lies nowhere in its picture or has
 * no name; buttons without an `id`; the same in the items of a trace's steps, which it names.
 */
function itemMistake(item: Item): string | undefined {
  if (item.kind === TRACE_KIND)
    for (const [i, step] of (item.data as KindData<typeof TRACE_KIND>).steps.entries())
      for (const [j, inner] of step.items.entries()) {
        const mistake = itemMistake(inner as Item);
        if (mistake)
          return `has in step ${i + 1}, item ${j + 1} (kind ${inner.kind}) an item that ${mistake}`;
      }
  if (["image/png", "image/jpeg", "image/webp"].includes(item.kind)) {
    const address = ["src", "url", "href"].find((key) => Object.hasOwn(item.data as object, key));
    if (address) return `has "${address}": a host fetches no image; send the file in "base64"`;
  }
  if (item.kind === "application/vnd.playground.file+json") {
    const { name } = item.data as KindData<typeof item.kind>;
    const saved = fileName(name);
    if (saved !== name)
      return `has the name ${JSON.stringify(name)}: a host saves it as ${JSON.stringify(saved)}`;
  }
  if (item.kind === "application/mathml+xml") {
    const formula = parseFormula((item.data as KindData<typeof item.kind>).mathml);
    if (typeof formula === "string") return `is drawn as its words, not as a formula: ${formula}`;
  }
  if (item.kind === SOUND_KIND) {
    const { base64, cues } = item.data as KindData<typeof SOUND_KIND>;
    const wav = readWav(bytesOf(base64));
    if (typeof wav === "string") return `is shown as its words, and cannot be played: it is ${wav}`;
    const late = cues?.findIndex(({ startMs }) => startMs > wav.durationMs) ?? -1;
    if (late >= 0)
      return `lasts ${Math.round(wav.durationMs)} ms, and cue ${late + 1} begins after that: nobody hears it`;
  }
  if (item.areas?.length) {
    const view = viewOf(item);
    if (!view)
      return "has areas, and a page cannot place them: the picture says no size (an SVG's `viewBox`), or the root's `preserveAspectRatio` moves the drawing in it";
    const lost = item.areas.findIndex(({ box }) => !shareOf(box, view));
    if (lost >= 0)
      return `has an area that nobody sees: area ${lost + 1}, ${item.areas[lost]?.box.join(" ")}, in a picture of ${view.join(" ")}`;
    const nameless = item.areas.findIndex(({ label }) => !oneLine(label));
    if (nameless >= 0)
      return `has an area that a screen reader cannot name: area ${nameless + 1}, whose \`label\` has no letter`;
  }
  if (item.actions?.length && !item.id)
    return "has buttons (`actions`) and no `id`: a press names the item by it, so nobody can press them";
  return undefined;
}

/** What the outputs are set to when nobody set one, for a package whose language server reads it (D265). */
function settingsRead(manifest: Manifest): Pick<DocumentContext, "settings"> {
  if (!manifest.readsSettings) return {};
  const set = manifest.outputs.filter((output) => output.options || output.params);
  return { settings: Object.fromEntries(set.map((output) => [output.id, settingsOf(output)])) };
}

/**
 * What an example brings its run (D177), for an output that takes it, as the host sends a reader's,
 * with the default of each option and parameter.
 */
const inputsOf = (
  output: OutputDecl,
  stdin: string | undefined,
  argv: string[] | undefined,
): Pick<ProduceParams, "stdin" | "argv" | "options" | "args"> => ({
  ...(stdin !== undefined && output.takes?.includes("stdin") ? { stdin } : {}),
  ...(argv && output.takes?.includes("argv") ? { argv } : {}),
  ...settingsOf(output),
});

/** The values of a parameter that a run is tried with (D255): the ends of its range, or the other side of a switch. */
const endsOf = (param: OutputParam): ParamValue[] =>
  param.type === "boolean"
    ? [!param.default]
    : [param.minimum, param.maximum].filter(
        (end): end is number => end !== undefined && end !== param.default,
      );

type Example = Manifest["examples"][number];

/** The files of an example's `expected`, each with what prints it: an output, or all that Run gives. */
const expectedFiles = ({ expected }: Example): [string | undefined, string][] =>
  typeof expected === "string" ? [[undefined, expected]] : Object.entries(expected ?? {});

/** The status that an output of Run is to end with. */
const statusOf = ({ status = "ok", fails }: Example, output: string): string =>
  fails?.includes(output) ? "error" : status;

export async function checkPackage(dir: string, options: KitOptions = {}): Promise<Finding[]> {
  const problem = kitOptionsProblem(options);
  if (problem !== undefined) throw new TypeError(`checkPackage: the options: ${problem}`);
  const findings: Finding[] = [];
  const note = (check: string, ok: boolean, message?: string) =>
    findings.push(message === undefined ? { check, ok } : { check, ok, message });

  // 1. The manifest.
  let manifest: Manifest;
  try {
    const raw: unknown = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
    const result = validate(manifestSchema, raw);
    if (!result.ok) {
      note("manifest", false, formatIssues(result.issues));
      return findings;
    }
    manifest = result.value;
    note("manifest", true);
  } catch (error) {
    note("manifest", false, String(error));
    return findings;
  }

  // 2. The files.
  const paths = new Set<string>([manifest.grammar.path]);
  if (manifest.grammar.compiled) paths.add(manifest.grammar.compiled.path);
  for (const r of manifest.renderers ?? []) paths.add(r.module);
  for (const e of manifest.examples) {
    paths.add(e.path);
    for (const [id] of expectedFiles(e))
      if (id !== undefined && !manifest.outputs.some((o) => o.id === id))
        note(`example ${e.name}`, false, `its \`expected\` names ${id}, which is no output`);
    for (const id of e.fails ?? [])
      if (!manifest.outputs.some((o) => o.id === id && o.triggers.includes("run") && !o.tests))
        note(`example ${e.name}`, false, `its \`fails\` names ${id}, which is no output of Run`);
    for (const extra of [e.setup, e.prelude, e.tests, inputOf(e)?.path])
      if (extra) paths.add(extra);
    for (const file of e.files ?? []) paths.add(file.source);
    for (const kind of TAKES)
      if (e[kind] !== undefined && !manifest.outputs.some((o) => o.takes?.includes(kind)))
        note(`example ${e.name}`, false, `it brings ${kind}, which no output takes`);
  }
  checkReadsFiles(manifest, (ok, message) => note("files beside the code", ok, message));
  const { abbreviations } = manifest.editor ?? {};
  if (abbreviations) {
    paths.add(abbreviations.path);
    await checkFile("symbols", dir, abbreviations.path, abbreviationsFile, note);
  }
  // The files `project` and `l10n` name (D84).
  for (const f of manifest.project?.files ?? []) paths.add(f.source);
  for (const l of Object.values(manifest.l10n ?? {})) paths.add(l.path);
  let filesOk = true;
  for (const worker of manifest.workers)
    for (const variant of worker.variants)
      for (const file of variant.files) {
        try {
          // A file in parts: each part, then the whole they make, as a host joins it.
          // The stored bytes are checked here; an encoded file's decoded size below.
          const pieces = file.parts ?? [file];
          const chunks = await Promise.all(pieces.map((p) => readFile(join(dir, p.path))));
          for (const [i, chunk] of chunks.entries()) {
            const piece = pieces[i] as { path: string; hash: string; bytes: number };
            if (
              chunk.byteLength !== piece.bytes ||
              createHash("sha256").update(chunk).digest("hex") !== piece.hash
            ) {
              filesOk = false;
              note(`file ${piece.path}`, false, "its size or sha256 differs from the manifest's");
            }
          }
          if (file.parts) {
            const whole = Buffer.concat(chunks);
            if (
              whole.byteLength !== file.bytes ||
              createHash("sha256").update(whole).digest("hex") !== file.hash
            ) {
              filesOk = false;
              note(
                `file ${file.path}`,
                false,
                "the parts joined differ from the manifest's size or sha256",
              );
            }
          }
          // An encoded file: decoded as a host does, to the size the manifest lists.
          const { encoding, decoded: listed } = file;
          if (encoding && listed !== undefined) {
            const decoded = await unpacked(new Blob(chunks), { encoding, decoded: listed });
            if (decoded.size !== listed) {
              filesOk = false;
              note(
                `file ${file.path}`,
                false,
                `it decodes to ${decoded.size} bytes, the manifest lists ${listed}`,
              );
            }
          }
        } catch (error) {
          filesOk = false;
          const { code, message } = error as NodeJS.ErrnoException;
          note(
            `file ${file.path}`,
            false,
            code === "ENOENT" ? "missing" : `unreadable: ${message}`,
          );
        }
      }
  const isThere = (path: string) =>
    stat(join(dir, path)).then(
      () => true,
      () => false,
    );
  for (const path of paths) {
    if (!(await isThere(path))) {
      filesOk = false;
      note(`file ${path}`, false, "missing");
    }
  }
  // What an example prints is written by the kit itself, so a file of it that is not there yet is one
  // finding, and its example is checked without it.
  if (options.update === undefined) {
    const unwritten = new Set<string>();
    for (const [, path] of manifest.examples.flatMap(expectedFiles))
      if (!(await isThere(path))) unwritten.add(path);
    if (unwritten.size > 0) {
      const command = `paidia check ${dir} --update <examples-dir>`;
      note(
        "expected files",
        false,
        `missing: ${[...unwritten].join(", ")}; \`${command}\` writes what the examples print`,
      );
      const there = ({ expected, ...example }: Example): Example => {
        if (typeof expected === "string")
          return unwritten.has(expected) ? example : { ...example, expected };
        const files = Object.entries(expected ?? {}).filter(([, path]) => !unwritten.has(path));
        return files.length > 0 ? { ...example, expected: Object.fromEntries(files) } : example;
      };
      manifest = { ...manifest, examples: manifest.examples.map(there) };
    }
  }
  // The grammar, the symbols' names, renderer modules, examples, project sources and translations the page fetches itself, by their hashes (D51, D84).
  for (const { path, hash } of hashedFiles(manifest)) {
    const bytes = await readFile(join(dir, path)).catch(() => undefined);
    if (bytes && createHash("sha256").update(bytes).digest("hex") !== hash) {
      filesOk = false;
      note(`file ${path}`, false, "its sha256 differs from the manifest's");
    }
  }
  if (filesOk) note("files", true, lazySizes(manifest));
  try {
    const grammar = JSON.parse(await readFile(join(dir, manifest.grammar.path), "utf8")) as {
      scopeName?: unknown;
    };
    // `markup.*` is for prose (a theme makes it strings and italics): a warning, not a failure.
    const markup = [...scopesOf(grammar)].filter((s) => s.startsWith("markup."));
    if (markup.length > 0)
      note(
        "grammar scopes",
        true,
        `warning: markup scopes ${markup.slice(0, 5).join(", ")}${markup.length > 5 ? ", …" : ""} take prose styles; give code the scopes of a programming language (keyword, variable.parameter, constant.numeric, …)`,
      );
    note(
      "grammar",
      grammar.scopeName === manifest.grammar.scopeName,
      grammar.scopeName === manifest.grammar.scopeName
        ? undefined
        : `its scopeName is ${String(grammar.scopeName)}, the manifest says ${manifest.grammar.scopeName}`,
    );
    // Pages highlight with Shiki's JavaScript regex engine: every rule must
    // translate, and every example tokenize.
    const highlighter = new Highlighter([grammar as Grammar], {
      strict: true,
      translate,
    });
    const examples: string[] = [];
    for (const example of manifest.examples) {
      const text = await readFile(join(dir, example.path), "utf8");
      examples.push(text);
      highlighter.tokenize(manifest.grammar.scopeName, text);
    }
    note("grammar in the JavaScript regex engine", true);
    // A compiled form is the same grammar to a page: the same tokens on the examples and the
    // package's own files (D121).
    if (manifest.grammar.compiled) {
      const reason = verifyCompiled(
        await readFile(join(dir, manifest.grammar.path), "utf8"),
        await readFile(join(dir, manifest.grammar.compiled.path), "utf8"),
        [...examples, sampleText(dir)],
      );
      note("compiled grammar", reason === undefined, reason);
    }
  } catch (error) {
    note("grammar", false, String(error));
  }

  await checkTranslations(dir, manifest, note);

  if (options.remote) {
    await checkRemote(dir, manifest, options, options.remote, note);
    return findings;
  }

  // A worker with no browser variant runs on a remote only: `--engines` or `--remote` checks it.
  const remoteOnly = manifest.workers.filter((w) => w.variants.length === 0).map((w) => w.id);
  if (remoteOnly.length > 0) {
    note(
      "variants",
      true,
      `skipped: worker ${remoteOnly.join(", ")} has no browser variant; check it through a remote (--engines or --remote)`,
    );
    return findings;
  }

  // 3–7, for each variant: variant i of every worker (the last one if a worker has fewer).
  const count = Math.max(...manifest.workers.map((w) => w.variants.length));
  // What each variant that ran answered, to hold the others to the first (D162).
  const ran: { label: string; record: VariantRecord }[] = [];
  const labels = new Set<string>();
  for (let i = 0; i < count; i++) {
    const variants = manifest.workers.map((w) => ({
      worker: w,
      variant: w.variants[Math.min(i, w.variants.length - 1)] as Variant,
    }));
    // A variant is named by its workers' runtimes, and by its index (`StartOptions.variant`) if an
    // earlier one has the same name.
    const named = variants.map((c) => `${c.worker.id}:${c.variant.runtime}`).join("+");
    const label = labels.has(named) ? `${named}#${i}` : named;
    labels.add(named);
    const missing = variants.flatMap((c) => (c.variant.probes ?? []).filter((p) => !hasProbe(p)));
    if (missing.length > 0) {
      note(`variant ${label}`, true, `skipped: this Node.js lacks ${missing.join(", ")}`);
      continue;
    }
    const chosen = variants.map((c) => ({
      worker: c.worker,
      start: () => startNodeWorker(dir, c.variant),
    }));
    const record: VariantRecord = { runs: new Map() };
    await checkVariant(
      dir,
      manifest,
      chosen,
      label,
      declaresChecking(manifest, i),
      options,
      note,
      record,
    );
    if (record.complete) ran.push({ label, record });
  }
  const [first, ...others] = ran;
  if (first)
    for (const other of others) {
      const differ = differences(first.record, other.record);
      note(
        `${other.label}: as ${first.label}`,
        differ.length === 0,
        differ.length === 0 ? undefined : differ.join("; "),
      );
    }
  return findings;
}

/**
 * What a variant answered that every other must answer the same (D162): the language and its
 * version (`serverInfo` at `initialize`), and for each example what Run shows and its statuses.
 */
interface VariantRecord {
  server?: unknown;
  readonly runs: Map<string, { printed: string; statuses: string[] }>;
  /** It started and ran the examples. */
  complete?: boolean;
}

/** Where `other` answered otherwise than `first`. */
function differences(first: VariantRecord, other: VariantRecord): string[] {
  const out: string[] = [];
  if (!isDeepStrictEqual(other.server, first.server))
    out.push(
      `serverInfo ${JSON.stringify(other.server ?? null)}, the first variant's ${JSON.stringify(first.server ?? null)}`,
    );
  for (const [example, run] of first.runs) {
    const got = other.runs.get(example);
    if (got && got.printed !== run.printed)
      out.push(
        `Run on ${example} printed ${JSON.stringify(got.printed)}, the first variant ${JSON.stringify(run.printed)}`,
      );
    else if (got && !isDeepStrictEqual(got.statuses, run.statuses))
      out.push(
        `Run on ${example}: statuses ${got.statuses.join(", ")}, the first variant's ${run.statuses.join(", ")}`,
      );
  }
  return out;
}

type Note = (check: string, ok: boolean, message?: string) => void;

/** A JSON file of the package against its schema, and `more` of what is wrong with it. */
async function checkFile<T>(
  check: string,
  dir: string,
  path: string,
  schema: Schema<T>,
  note: Note,
  more: (value: T) => string[] = () => [],
): Promise<void> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(join(dir, path), "utf8"));
  } catch (error) {
    note(check, false, `${path}: ${String(error)}`);
    return;
  }
  const result = validate(schema, raw);
  const problems = result.ok ? more(result.value) : [formatIssues(result.issues)];
  note(check, problems.length === 0, problems.length === 0 ? undefined : problems.join("; "));
}

/**
 * The `l10n` files (D84): each is a catalogue (`l10nFile`), and names only outputs, their parts,
 * options, values, groups and examples the manifest declares, so a translation never points at
 * nothing.
 */
async function checkTranslations(dir: string, manifest: Manifest, note: Note): Promise<void> {
  for (const [tag, entry] of Object.entries(manifest.l10n ?? {})) {
    await checkFile(`l10n ${tag}`, dir, entry.path, l10nFile, note, (titles) =>
      strayTitles(manifest, titles),
    );
  }
}

/** How many runs as long as may be a session should have the CPU time for, at least. */
const LONG_RUNS = 5;

/** A warning where a worker asks for so little CPU time that a few long runs of a reader use it up. */
function fewSeconds(manifest: Manifest, { workers }: RemoteSpec): string | undefined {
  const longest = Math.max(0, ...manifest.outputs.map((o) => defaultTimeout(o, "run"))) / 1000;
  const few = Object.entries(workers).flatMap(([id, { limits }]) =>
    limits?.cpuSeconds !== undefined && limits.cpuSeconds < LONG_RUNS * longest
      ? [`worker ${id} asks for ${limits.cpuSeconds} s`]
      : [],
  );
  return few.length === 0
    ? undefined
    : `warning: \`cpuSeconds\` is for all runs of a reader's session together, and one may take ${longest} s (\`timeoutMs\`): ${few.join(", ")}`;
}

/**
 * Every worker through a remote, as a page would run it (docs/protocol.md §8):
 * the remote's own spec (if its directory is given) against the manifest, the
 * remote's refusals, then checks 3–7.
 */
async function checkRemote(
  dir: string,
  manifest: Manifest,
  options: KitOptions,
  remote: RemoteOptions,
  note: (check: string, ok: boolean, message?: string) => void,
): Promise<void> {
  const build = await sha256Hex(await readFile(join(dir, "manifest.json")));
  const target = remote;
  if (remote.engines !== undefined) {
    try {
      const spec = validate(
        remoteSpecSchema,
        JSON.parse(
          await readFile(join(remote.engines, `${manifest.id}.${build}`, "remote.json"), "utf8"),
        ),
      );
      if (!spec.ok) note("remote.json", false, formatIssues(spec.issues));
      else {
        const problems = await checkRemoteSpec(manifest, build, spec.value);
        note(
          "remote.json",
          problems.length === 0,
          problems.join("; ") || fewSeconds(manifest, spec.value),
        );
      }
    } catch (error) {
      note("remote.json", false, String(error));
    }
  }
  // The refusals a remote owes every client.
  const expectClose = (
    check: string,
    code: number,
    got: { code: number; reason: string } | undefined,
  ) =>
    note(
      check,
      got?.code === code,
      got?.code === code
        ? undefined
        : `expected ${code}, got ${got ? describeClose(got) : "no close"}`,
    );
  expectClose("remote: a bad hello", CloseCodes.badHello, await probeClose(target, "not a hello"));
  expectClose(
    "remote: an unknown build",
    CloseCodes.notFound,
    await probeClose(
      target,
      JSON.stringify({
        paidia: REMOTE_PROTOCOL,
        package: manifest.id,
        worker: manifest.workers[0]?.id,
        build: "0".repeat(64),
        ...(target.ticket ? { ticket: await target.ticket() } : {}),
      }),
    ),
  );
  const chosen = manifest.workers.map((w) => ({
    worker: w,
    start: () => startRemoteWorker(target, { package: manifest.id, build, worker: w.id }),
  }));
  // A worker with browser variants runs its first on the remote (`worker world`).
  await checkVariant(dir, manifest, chosen, "remote", declaresChecking(manifest, 0), options, note);
}

async function checkVariant(
  dir: string,
  manifest: Manifest,
  chosen: { worker: Manifest["workers"][number]; start: () => NodeWorker }[],
  label: string,
  /** Whether the variant declares `checking`: the kit names it, and waits for it. */
  declared: boolean,
  options: KitOptions,
  note: (check: string, ok: boolean, message?: string) => void,
  /** Told what the variant answered, for the comparison of variants. */
  record?: VariantRecord,
): Promise<void> {
  const patience = options.patienceMs ?? 60_000;
  // A page gives no line to a package that does not say it asks for one.
  const lines = manifest.workers.flatMap(declaredFeatures).includes("input")
    ? options.input
    : undefined;
  const started = chosen.map((c) => ({ ...c, node: c.start() }));
  const at = (check: string) => `${label}: ${check}`;
  // The features the package named at `initialize`, once it answered: the session's checks run then.
  let named: string[] | undefined;
  // What each output gave on each example, for the check of runs at the same time.
  const alone: Alone[] = [];
  try {
    try {
      await Promise.all(started.map((s) => s.node.ready));
      note(at("start"), true);
    } catch (error) {
      note(at("start"), false, traceOf(error));
      return;
    }
    const { router, ended, fallen } = connect(started);
    const client = new Client(router);
    const malformed: string[] = [];
    client.onMalformed = (r) => malformed.push(r);
    router.onMalformed = (w, r) => malformed.push(`${w}: ${r}`);

    // 3. initialize.
    const init = await client
      .request<{
        serverInfo?: unknown;
        capabilities?: {
          hoverProvider?: unknown;
          completionProvider?: unknown;
          experimental?: {
            playground?: { version?: unknown; features?: unknown };
          };
        };
      }>(
        "initialize",
        {
          processId: null,
          rootUri: null,
          // The kit names `checking` to a variant that declares it, `input` to a package that
          // declares it and only with lines to answer, and gives the locale a page would (D84).
          locale: "en",
          capabilities: clientCapabilities([
            ...(declared ? ["checking"] : []),
            ...(lines ? ["input"] : []),
          ]),
        },
        { timeoutMs: patience },
      )
      .result.catch((error: unknown) => {
        note(at("initialize"), false, String(error));
        return undefined;
      });
    if (!init) return;
    if (record) record.server = init.serverInfo;
    named = workerFeatures(init);
    const playground = init.capabilities?.experimental?.playground;
    if (manifest.outputs.length === 0 && playground === undefined) note(at("initialize"), true);
    else if (playground?.version !== 1)
      note(at("initialize"), false, "no playground capability of version 1");
    else note(at("initialize"), true);
    // The worker's features, if it names any (D84): a list of distinct names.
    if (playground?.features !== undefined) {
      const list = validate(serverCapability, playground);
      note(
        at("features"),
        list.ok,
        list.ok ? `names ${named.join(", ") || "none"}` : formatIssues(list.issues),
      );
    }
    client.notify("initialized", {});

    let version = 0;
    /** Opens `text`, or tells it `again`, with what goes with it (D179). */
    const open = (
      name: string,
      text: string,
      beside: DocumentContext = NO_CONTEXT,
      again = false,
    ) => {
      const uri = `playground:///conformance/${name}${manifest.extensions[0] ?? ""}`;
      const textDocument = { uri, version: ++version };
      checked.opened(uri, version);
      client.notify(METHOD.documentContext.name, {
        ...beside,
        ...settingsRead(manifest),
        textDocument,
      });
      if (again)
        client.notify("textDocument/didChange", { textDocument, contentChanges: [{ text }] });
      else {
        const languageId = manifest.languageId ?? manifest.id;
        client.notify("textDocument/didOpen", {
          textDocument: { ...textDocument, languageId, text },
        });
      }
      return uri;
    };
    // A document's diagnostics once the worker checked it (D162): an incremental server's first
    // empty list is not its answer.
    const checked = new CheckedDiagnostics<unknown[]>(declared);
    client.onNotification(METHOD.diagnostics.name, (p) => {
      const params = validate(METHOD.diagnostics.params, p);
      if (!params.ok) return;
      const diagnostics = params.value.diagnostics ?? [];
      const failed = diagnostics.find((d) => member(d, "code") === CHECKER_FAILED);
      if (failed) malformed.push(`the check of a document: ${member(failed, "message")}`);
      checked.published(params.value.uri, diagnostics);
    });
    client.onNotification(METHOD.checking.name, (p) => {
      const params = validate(checkingParams, p);
      if (params.ok) checked.checking(params.value);
    });
    const diagnosticsOf = (uri: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        // Bound before `wait` can call back, which it does only once the document is checked.
        let stop = () => {};
        const timer = setTimeout(() => {
          stop();
          reject(
            new Timeout(
              checked.unchecked(uri)
                ? "the worker said it had ranges left to check, and never that none were left"
                : "no diagnostics published",
            ),
          );
        }, patience);
        stop = checked.wait(uri, (d) => {
          clearTimeout(timer);
          resolve(d);
        });
        void ended("lsp").then((why) => {
          clearTimeout(timer);
          stop();
          reject(why);
        });
      });

    // 4. Editor features.
    if (options.diagnostic) {
      const uri = open("diagnostic", options.diagnostic.text);
      await diagnosticsOf(uri).then(
        (d) =>
          note(
            at("diagnostics"),
            d.length > 0,
            d.length > 0 ? undefined : "none for an erroneous document",
          ),
        (e: unknown) => note(at("diagnostics"), false, String(e)),
      );
    }
    if (options.hover) {
      const uri = open("hover", options.hover.text);
      const { line, character, contains } = options.hover;
      await client
        .request<{ contents?: unknown } | null>(
          "textDocument/hover",
          { textDocument: { uri }, position: { line, character } },
          { timeoutMs: patience },
        )
        .result.then(
          (h) => {
            // What the reader reads: plain text, not the JSON that carries it.
            const shown = hoverText(h?.contents);
            note(
              at("hover"),
              shown.includes(contains),
              shown.includes(contains) ? undefined : `got ${JSON.stringify(shown)}`,
            );
          },
          (e: unknown) => note(at("hover"), false, String(e)),
        );
    } else if (init.capabilities?.hoverProvider && manifest.examples[0]) {
      const uri = open("hover-any", await readFile(join(dir, manifest.examples[0].path), "utf8"));
      await client
        .request(
          "textDocument/hover",
          { textDocument: { uri }, position: { line: 0, character: 0 } },
          { timeoutMs: patience },
        )
        .result.then(
          () => note(at("hover"), true),
          (e: unknown) => note(at("hover"), false, String(e)),
        );
    }
    if (options.completion) {
      const uri = open("completion", options.completion.text);
      const { line, character, label: wanted } = options.completion;
      await client
        .request<unknown>(
          "textDocument/completion",
          { textDocument: { uri }, position: { line, character } },
          { timeoutMs: patience },
        )
        .result.then(
          (c) => {
            const items = (
              Array.isArray(c) ? c : ((c as { items?: unknown[] } | null)?.items ?? [])
            ) as { label?: string }[];
            const found = items.some((i) => i.label === wanted);
            note(
              at("completion"),
              found,
              found ? undefined : `${wanted} not among ${items.length} items`,
            );
          },
          (e: unknown) => note(at("completion"), false, String(e)),
        );
    }
    const ask = <T>(method: string, params: unknown) =>
      client.request<T>(method, params, { timeoutMs: patience }).result;
    if (options.inlayHints) {
      const { text, range, contains } = options.inlayHints;
      const uri = open("inlay-hints", text);
      const lines = text.split("\n");
      await ask<{ label?: unknown }[] | null>("textDocument/inlayHint", {
        textDocument: { uri },
        range: range ?? {
          start: { line: 0, character: 0 },
          end: { line: lines.length - 1, character: (lines.at(-1) ?? "").length },
        },
      }).then(
        (hints) => {
          const labels = (hints ?? []).map((h) => hintLabel(h.label));
          const found = labels.some((l) => l.includes(contains));
          note(
            at("inlay hints"),
            found,
            found ? undefined : `${JSON.stringify(contains)} not among ${JSON.stringify(labels)}`,
          );
        },
        (e: unknown) => note(at("inlay hints"), false, String(e)),
      );
    }
    if (options.signatureHelp) {
      const { text, line, character, contains } = options.signatureHelp;
      const uri = open("signature-help", text);
      await ask<{ signatures?: { label?: string }[] } | null>("textDocument/signatureHelp", {
        textDocument: { uri },
        position: { line, character },
      }).then(
        (help) => {
          const labels = (help?.signatures ?? []).map((s) => s.label ?? "");
          const found = labels.some((l) => l.includes(contains));
          note(
            at("signature help"),
            found,
            found ? undefined : `${JSON.stringify(contains)} not among ${JSON.stringify(labels)}`,
          );
        },
        (e: unknown) => note(at("signature help"), false, String(e)),
      );
    }
    if (options.definition) {
      const { text, line, character, target } = options.definition;
      const uri = open("definition", text);
      await ask<unknown>("textDocument/definition", {
        textDocument: { uri },
        position: { line, character },
      }).then(
        (found) => {
          type Place = { range?: { start: Position }; targetSelectionRange?: { start: Position } };
          const places = (Array.isArray(found) ? found : found ? [found] : []) as Place[];
          const start = places[0]?.range?.start ?? places[0]?.targetSelectionRange?.start;
          const ok =
            start !== undefined &&
            (target === undefined ||
              (start.line === target.line &&
                (target.character === undefined || start.character === target.character)));
          note(
            at("definition"),
            ok,
            ok
              ? undefined
              : start === undefined
                ? "no place for the name"
                : `starts at ${start.line}:${start.character}, expected ${target?.line}${target?.character === undefined ? "" : `:${target.character}`}`,
          );
        },
        (e: unknown) => note(at("definition"), false, String(e)),
      );
    }
    if (options.wordCompletion) {
      const { text, line, character, label } = options.wordCompletion;
      const wordChars = manifest.editor?.wordChars;
      const outside = [...label].filter(
        (c) => !/[\p{L}\p{N}_]/u.test(c) && !wordChars?.includes(c),
      );
      if (!wordChars) note(at("word completion"), false, "the manifest has no editor.wordChars");
      else if (!label.split("").some((c) => wordChars.includes(c)))
        note(at("word completion"), false, `${label} has none of the word characters ${wordChars}`);
      else if (outside.length > 0)
        note(at("word completion"), false, `${label} has characters that are not word characters`);
      else {
        const uri = open("word-completion", text);
        await ask<unknown>("textDocument/completion", {
          textDocument: { uri },
          position: { line, character },
        }).then(
          (c) => {
            const items = (
              Array.isArray(c) ? c : ((c as { items?: unknown[] } | null)?.items ?? [])
            ) as { label?: string }[];
            const found = items.some((i) => i.label === label);
            note(
              at("word completion"),
              found,
              found ? undefined : `${label} not among ${items.length} items`,
            );
          },
          (e: unknown) => note(at("word completion"), false, String(e)),
        );
      }
    }

    let told = false;
    await checkContext(
      manifest,
      options.documentContext,
      options.diagnostic?.text ?? "",
      async (text, beside) => {
        const uri = open("document-context", text, beside, told);
        told = true;
        return ((await diagnosticsOf(uri)) as Diagnostic[])
          .filter((d) => (d.severity ?? 1) === 1)
          .map((d) => ({ line: d.range?.start.line ?? 0, message: d.message }));
      },
      (ok, message) => note(at("document context"), ok, message),
    );

    // 5. Outputs on every example.
    const streamed = new Map<string | number, Item[]>();
    client.onNotification(METHOD.progress.name, (p) => {
      const { request, step } = (p ?? {}) as { request?: unknown; step?: unknown };
      if ((typeof request !== "number" && typeof request !== "string") || typeof step !== "string")
        malformed.push(`${METHOD.progress.name}: expected { request, step }`);
    });
    client.onNotification(METHOD.items.name, (p) => {
      const params = streamedItems(p);
      if (!params) {
        malformed.push(`${METHOD.items.name}: expected { request, items }`);
        return;
      }
      const list = streamed.get(params.request) ?? [];
      for (const raw of params.items) {
        const item = checkItem(raw);
        if (typeof item === "string") malformed.push(`an item: ${item}`);
        else list.push(item);
      }
      streamed.set(params.request, list);
    });
    if (options.input && !lines)
      note(at("input"), false, "lines were given, and no variant declares the feature `input`");
    // The produces that run now: a request for input names one of them.
    const running = new Set<Id>();
    const track = <P extends { readonly id: Id; readonly result: Promise<unknown> }>(
      pending: P,
    ) => {
      running.add(pending.id);
      void pending.result.then(
        () => running.delete(pending.id),
        () => running.delete(pending.id),
      );
      return pending;
    };
    if (lines) answerInput(client, lines, running, (why) => malformed.push(why));
    const produce = async (
      output: OutputDecl,
      uri: string,
      trigger: Trigger,
      text: string,
      given: {
        /** The page's tests (D193). */
        tests?: string;
        /** Its own text in place of the document's (D145). */
        own?: { text: string; firstLine: number };
        /** The run's inputs (D84), as the host sends them. */
        inputs?: Pick<ProduceParams, "stdin" | "argv" | "options" | "args" | "session">;
        /** Where the caret is, for an output that needs a position: the start by default. */
        caret?: "start" | "end";
        /** With none of the output's parameters, as a host sends it that does not know them (D255). */
        bare?: boolean;
      } = {},
    ) => {
      const pending = track(
        client.request<ProduceResult>(
          METHOD.produce.name,
          {
            output: output.id,
            textDocument: { uri, ...given.own },
            trigger,
            ...(output.needs ? { range: rangeOf(output, text, given.caret) } : {}),
            ...(given.tests === undefined ? {} : { tests: given.tests }),
            ...given.inputs,
            ...settingsOf(given.bare ? { ...output, params: [] } : output, given.inputs),
          },
          { timeoutMs: patience },
        ),
      );
      const result = await pending.result;
      const items = [...(streamed.get(pending.id) ?? [])];
      for (const raw of result.items ?? []) {
        const item = checkItem(raw);
        if (typeof item === "string") throw new Error(`an item: ${item}`);
        items.push(item);
      }
      for (const item of items) {
        if (item.op === "clear") continue;
        const mistake = itemMistake(item);
        if (mistake) throw new Error(`an item of kind ${item.kind} ${mistake}`);
        if (!output.kinds.includes(item.kind))
          throw new Error(`an item of kind ${item.kind}, which ${output.id} does not declare`);
        // Nothing draws here, so the words came; in a browser with no canvas for it, an image does.
        if (item.kind === CANVAS_KIND && !output.kinds.includes("image/png"))
          throw new Error(
            `a canvas, and ${output.id} does not declare image/png: what a page shows that gives none`,
          );
      }
      return { result, items };
    };
    const read = (path: string | undefined) =>
      path === undefined ? Promise.resolve(undefined) : readFile(join(dir, path), "utf8");
    /** Where `--update` writes a file the manifest names: beside its example, by its name there. */
    const written = (example: { path: string }, path: string) => {
      const inside = relative(dirname(example.path), path);
      return join(options.update ?? "", inside.startsWith("..") ? path : inside);
    };
    const save = async (example: { path: string }, path: string, text: string) => {
      const target = written(example, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text);
    };
    /** Compares what `example` printed with its file, or writes the file: whether it is as it should be. */
    const compare = async (example: Example, path: string, got: string) => {
      if (options.update !== undefined) {
        await save(example, path, got);
        return { ok: true, message: `wrote ${written(example, path)}` };
      }
      const expected = (await read(path)) ?? "";
      return got === expected
        ? { ok: true }
        : {
            ok: false,
            message: `printed ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`,
          };
    };
    const hears = listener(started);
    for (const example of manifest.examples) {
      const { doc, given, beside } = await exampleSent(dir, manifest, example);
      const stdin = await read(inputOf(example)?.path);
      const text = doc.text;
      const uri = open(`example-${example.name.replace(/[^A-Za-z0-9-]/g, "-")}`, text, beside);
      const files = new Map(expectedFiles(example));
      // What Run shows: the text of every output that runs on Run, in order (D56).
      let printed = "";
      const statuses: string[] = [];
      const wanted: string[] = [];
      let ran = true;
      for (const output of manifest.outputs) {
        // Every trigger the output declares is produced once, as a host would ask.
        for (const trigger of output.triggers) {
          const check = at(
            `${output.id}${output.triggers.length > 1 ? ` (${trigger})` : ""} on ${example.name}`,
          );
          try {
            const inputs = inputsOf(output, stdin, example.argv);
            const during = hearing(hears);
            const { result, items } = await produce(output, uri, trigger, text, {
              ...given,
              inputs,
            }).finally(during.stop);
            const range = output.needs ? { range: rangeOf(output, text) } : {};
            alone.push({
              ...{ of: example.name, text, beside, status: result.status, items },
              params: { output: output.id, trigger, ...range, ...given, ...inputs },
              heard: during.stop(),
            });
            // What Run shows: not what Check does (D193), whose verdicts have a check of their own.
            if (trigger === "run" && !output.tests) {
              printed += itemsToText(items);
              statuses.push(`${output.id}: ${result.status}`);
              wanted.push(`${output.id}: ${statusOf(example, output.id)}`);
              if (result.status !== statusOf(example, output.id)) ran = false;
            }
            note(check, true);
            // The output's printed text, from its first trigger's answer.
            const path = files.get(output.id);
            if (path !== undefined && trigger === output.triggers[0]) {
              const { ok, message } = await compare(example, path, itemsToText(items));
              note(at(`${output.id} text on ${example.name}`), ok, message);
            }
          } catch (error) {
            note(check, false, String(error));
            if (trigger === "run" && !output.tests) ran = false;
          }
        }
      }
      record?.runs.set(example.name, { printed, statuses });
      const path = files.get(undefined);
      if (path !== undefined || statuses.length > 0) {
        // Without a file for all of it, the statuses alone.
        const { ok, message } =
          path === undefined ? { ok: true } : await compare(example, path, printed);
        const wrong = ran
          ? undefined
          : `statuses ${statuses.join(", ")}, expected ${example.fails ? wanted.join(", ") : (example.status ?? "ok")}`;
        note(at(`Run on ${example.name}`), ok && ran, ok ? (wrong ?? message) : message);
      }
    }

    if (record) record.complete = true;

    // The outputs that answer a page's tests (D193).
    let asked = 0;
    await checkTests({
      manifest,
      note: (check, ok, message) => note(at(check), ok, message),
      answer: async (example, output, { code, tests }) => {
        const sent = await exampleSent(dir, manifest, example, code);
        const uri = open(`tests-${++asked}`, sent.doc.text, sent.beside);
        const { result, items } = await produce(output, uri, "run", sent.doc.text, {
          ...(tests ? sent.given : {}),
          inputs: inputsOf(output, await read(inputOf(example)?.path), example.argv),
        });
        return { status: result.status, items };
      },
    });

    /** Asks once more for what `one` gave, on the document `uri` or with a text of its own. */
    const again = async (one: Alone, uri: string, own?: { text: string; firstLine: number }) => {
      const { output: id, trigger, tests, range: _, ...inputs } = one.params;
      const output = manifest.outputs.find((o) => o.id === id) as OutputDecl;
      const { result, items } = await produce(output, uri, trigger, one.text, {
        ...(tests === undefined ? {} : { tests }),
        inputs,
        ...(own ? { own } : {}),
      });
      return { status: result.status, items };
    };
    const asDocument = (one: Alone) =>
      again(one, open(`text-again-${++asked}`, one.text, one.beside));
    const textWay = {
      alone,
      note: (check: string, ok: boolean, message?: string) => note(at(check), ok, message),
    };
    await checkTextWay({
      ...textWay,
      way: OWN_TEXT,
      answer: (one, own) => {
        const { firstLine, files } = one.beside;
        if (!own) return asDocument(one);
        const uri = open(`own-text-${++asked}`, "", { ...NO_CONTEXT, files });
        return again(one, uri, { text: one.text, firstLine });
      },
    });

    // A change as a range, to the workers that asked for them (`checks/changes.ts`).
    const ranged = (role: "lsp" | "outputs") =>
      router.those().some((w) => w.serves.includes(role) && router.takesRanges(w));
    /** Puts the piece that a document was opened without into it, as a page tells an edit. */
    const putIn = (uri: string, change: PieceLeftOut["change"], text: string) => {
      const textDocument = { uri, version: ++version };
      checked.opened(uri, version);
      const params = { textDocument, contentChanges: [change] };
      router.sendTo(router.those(), notification(METHOD.didChange.name, params), text);
    };
    /** Says that the kit had no text to send a worker in this way, and what to give. */
    const unproved = (what: string, give: string) =>
      note(
        at(`${what} ${RANGED.name}`),
        true,
        `not proved: its worker asks for incremental sync (\`textDocumentSync\`); give ${give}`,
      );
    if (ranged("outputs")) {
      const sent = await checkTextWay({
        ...textWay,
        way: RANGED,
        answer: async (one, way) => {
          if (!way) return asDocument(one);
          const { codeStart, afterLength } = one.beside;
          const piece = withoutMiddle(one.text, codeStart, one.text.length - afterLength);
          if (!piece) return undefined;
          const uri = open(`ranged-${++asked}`, piece.before, one.beside);
          putIn(uri, piece.change, one.text);
          return again(one, uri);
        },
      });
      if (!sent)
        unproved(
          "outputs",
          "an example of three characters or more for which Run prints something",
        );
    }
    const wrong = options.diagnostic?.text;
    const piece = wrong === undefined ? undefined : withoutMiddle(wrong);
    if (ranged("lsp") && !piece)
      unproved(
        "diagnostics",
        "the option `diagnostic`, a wrong program of three characters or more",
      );
    if (ranged("lsp") && wrong !== undefined && piece) {
      const check = at(`diagnostics ${RANGED.name}`);
      /** The places, sorted: a list of diagnostics has no order. */
      const found = (uri: string) =>
        (checked.now(uri) as Diagnostic[] | undefined)
          ?.map((d) => JSON.stringify(d.range))
          .sort()
          .join(", ");
      let gone: Error | undefined;
      void ended("lsp").then((why) => {
        gone = why;
      });
      try {
        const whole = open(`ranged-${++asked}`, wrong);
        const uri = open(`ranged-${++asked}`, piece.before);
        // Those of the text before are not taken for those of the change.
        await Promise.all([whole, uri].map(diagnosticsOf));
        putIn(uri, piece.change, wrong);
        await diagnosticsOf(uri);
        // A server may publish a list in parts: in the end the two are the same.
        const until = performance.now() + patience;
        while (!gone && found(uri) !== found(whole) && performance.now() < until)
          await new Promise((resolve) => setTimeout(resolve, 20));
        if (gone) throw gone;
        const same = found(uri) === found(whole);
        note(
          check,
          same,
          same
            ? undefined
            : `at [${found(uri)}], and at [${found(whole)}] for the same text opened as a whole: ${RANGED.advice}`,
        );
      } catch (error) {
        note(check, false, String(error));
      }
    }

    // 5b. A `change` output on a document it cannot be produced from.
    if (options.invalid) {
      const uri = open("invalid", options.invalid.text);
      for (const output of manifest.outputs.filter((o) => o.triggers.includes("change"))) {
        const check = at(`${output.id} on an invalid document`);
        try {
          const { result, items } = await produce(output, uri, "change", options.invalid.text);
          const failed = result.status === "error" && items.length > 0;
          note(
            check,
            failed,
            failed
              ? undefined
              : `answered ${result.status} with ${items.length} items, expected error with its reason`,
          );
        } catch (error) {
          note(check, false, String(error));
        }
      }
    }

    // 5c. What outputs declare beyond version 1 (D84): each is produced as a host would ask.
    const sample = manifest.examples[0];
    if (sample) {
      const { doc, given: base, beside } = await exampleSent(dir, manifest, sample);
      const uri = open("additions", doc.text, beside);
      const answer = async (
        check: string,
        output: OutputDecl,
        trigger: Trigger,
        extra: Parameters<typeof produce>[4] = {},
        on = { uri, text: doc.text },
      ) => {
        try {
          await produce(output, on.uri, trigger, on.text, { ...base, ...extra });
          note(at(check), true);
        } catch (error) {
          note(at(check), false, String(error));
        }
      };
      await checkFiles({
        manifest,
        doc,
        beside,
        answer: (check, output, trigger, text, told) =>
          answer(check, output, trigger, {}, { uri: open("files", text, told), text }),
      });
      for (const output of manifest.outputs) {
        const trigger = output.triggers[0] as Trigger;
        // takes: a line of input and an argument, as a reader would give them.
        if (output.takes)
          await answer(`${output.id} takes ${output.takes.join(" and ")}`, output, trigger, {
            inputs: {
              ...(output.takes.includes("stdin") ? { stdin: "conformance\n" } : {}),
              ...(output.takes.includes("argv") ? { argv: ["conformance"] } : {}),
            },
          });
        // options: every value of every option, one at a time, the rest at their defaults.
        for (const option of output.options ?? [])
          for (const value of option.values)
            await answer(`${output.id} option ${option.id}=${value.id}`, output, trigger, {
              inputs: { options: { [option.id]: value.id } },
            });
        // params (D255): both ends of a number's range and the other side of a switch, the rest at their defaults.
        for (const param of output.params ?? [])
          for (const value of endsOf(param))
            await answer(`${output.id} parameter ${param.id}=${value}`, output, trigger, {
              inputs: { args: { [param.id]: value } },
            });
        // An older host sends none: the defaults say what the output does then.
        if (output.params?.length) {
          const check = at(`${output.id} without its parameters does as with their defaults`);
          const told = async (bare: boolean) => {
            const run = await produce(output, uri, trigger, doc.text, { ...base, bare });
            return `${run.result.status}: ${itemsToText(run.items)}`;
          };
          const status = (said: string) => said.slice(0, said.indexOf(":"));
          try {
            const [without, defaults] = [await told(true), await told(false)];
            // An output with a time in it differs from run to run by itself, and of that only the status counts. Two
            // runs may well take equally long, so it gets several more to show that it changes.
            let fits = without === defaults;
            for (let n = 0; !fits && n < 5 && status(without) === status(defaults); n++)
              fits = (await told(false)) !== defaults || (await told(true)) !== without;
            note(
              check,
              fits,
              `without: ${JSON.stringify(without)}, with the defaults: ${JSON.stringify(defaults)}`,
            );
          } catch (error) {
            note(check, false, String(error));
          }
        }
        // session (D98): runs in one environment, in another, then that environment forgotten
        // and both released, as a host does when the reader resets and the playgrounds go. A
        // name is the page's: one that names a property of every object is a name like another.
        if (output.session) {
          const named = (session: string) => ({ inputs: { session } });
          await answer(`${output.id} runs in a session`, output, trigger, named("conformance"));
          await answer(`${output.id} runs again in it`, output, trigger, named("conformance"));
          await answer(`${output.id} runs in another session`, output, trigger, named("other"));
          await answer(
            `${output.id} runs in a session named constructor`,
            output,
            trigger,
            named("constructor"),
          );
          const check = at(`${output.id} forgets a session`);
          await client
            .request(METHOD.reset.name, { session: "conformance" }, { timeoutMs: patience })
            .result.then(
              (result) =>
                note(check, result === null, result === null ? undefined : "answered a result"),
              (e: unknown) => note(check, false, String(e)),
            );
          await answer(
            `${output.id} runs again after the reset`,
            output,
            trigger,
            named("conformance"),
          );
          client.notify(METHOD.release.name, {
            refs: [],
            sessions: ["conformance", "other", "constructor"],
          });
        }
        // follow: asked again at another caret, as a host does when the cursor moves.
        if (output.follow) {
          await answer(`${output.id} follows the cursor (start)`, output, "demand", {
            caret: "start",
          });
          await answer(`${output.id} follows the cursor (end)`, output, "demand", { caret: "end" });
        }
      }
    }

    // 6. Stop.
    let computes = false;
    const first = manifest.examples[0];
    const output = manifest.outputs.find((o) => o.triggers.includes("run")) ?? manifest.outputs[0];
    if (first && output) {
      const example = await readFile(join(dir, first.path), "utf8");
      const runs = (name: string, text: string, timeoutMs = 250 + (output.timeoutMs ?? 5000)) =>
        track(
          client.request(
            METHOD.produce.name,
            {
              output: output.id,
              textDocument: { uri: open(name, text) },
              trigger: output.triggers[0] ?? "run",
            },
            { timeoutMs },
          ),
        );
      const settled = (run: Promise<unknown>) =>
        run.then(
          () => undefined,
          (error: unknown) => error,
        );
      // By how the run ended, and by the one after it: a write that met the stop may have left the
      // runtime unable to run again.
      const stopped = async (check: string, ended: unknown) => {
        if (ended instanceof Timeout) {
          computes = true;
          note(at(check), true, "no answer after a cancel: the host restarts this worker");
        } else if (
          ended === undefined ||
          (ended instanceof RpcError &&
            (ended.code === ErrorCodes.RequestCancelled || ended.code === ErrorCodes.OutputTooLong))
        ) {
          const after = await settled(runs(`after ${check}`, example, patience).result);
          computes = after instanceof Timeout;
          note(
            at(check),
            after === undefined,
            after === undefined ? undefined : `the run after the stopped one: ${String(after)}`,
          );
        } else note(at(check), false, String(ended));
      };
      const pending = runs("cancel", example);
      pending.cancel();
      await stopped("cancel", await settled(pending.result));
      if (options.endless && !computes) {
        const run = runs("endless", options.endless.text, patience);
        const over = settled(run.result);
        const wait = <T>(ms: number, then: T) =>
          new Promise<T>((resolve) => setTimeout(resolve, ms, then));
        let ended: unknown = "runs";
        while (ended === "runs" && !streamed.get(run.id)?.length)
          ended = await Promise.race([over, wait(20, "runs")]);
        if (ended === "runs") {
          run.cancel();
          // As long as a host waits after Stop (docs/protocol.md §4.4).
          await stopped("endless", await Promise.race([over, wait(1000, new Timeout(""))]));
        } else if (ended instanceof RpcError && ended.code === ErrorCodes.OutputTooLong) {
          // So fast that it met the bound on a run's output before the stop.
          await stopped("endless", ended);
        } else {
          computes = ended instanceof Timeout;
          const why = ended === undefined ? "" : `: ${String(ended)}`;
          note(
            at("endless"),
            false,
            computes ? "the program printed nothing" : `the program ended by itself${why}`,
          );
        }
      }
    }

    // A worker that still computes answers nothing.
    if (!computes)
      await client.request("shutdown", undefined, { timeoutMs: patience }).result.catch(() => {});

    // 7. Containment, and what was said wrong.
    const refused = started.flatMap((s) => s.node.refused);
    const viaRemote = started.every((s) => "closedWith" in s.node);
    note(
      at("no requests"),
      refused.length === 0,
      refused.length === 0
        ? viaRemote
          ? "not observable through a remote: its world refuses them as in a local run"
          : undefined
        : `tried ${refused.join(", ")}`,
    );
    // A worker that ended by itself, also where no check waited for its answer.
    for (const { id, why } of fallen()) note(at(`worker ${id}`), false, why);
    const dropped = started.reduce((n, s) => n + s.node.dropped, 0);
    note(
      at("messages"),
      malformed.length === 0 && dropped === 0,
      malformed.length + dropped === 0
        ? undefined
        : [...malformed, ...(dropped ? [`${dropped} non-string messages`] : [])].join("; "),
    );
    client.close();
    router.close();
  } finally {
    await Promise.all(started.map((s) => s.node.terminate()));
  }
  if (named === undefined) return;
  await checkOutputsAlone(dir, manifest, chosen, label, options, note);
  await checkSteps(dir, manifest, chosen, label, options, note);
  await checkTogether({
    ...{ manifest, chosen, alone, patience, checking: declared, waits: options.waits },
    note: (ok, message) => note(at("runs together"), ok, message),
  });
  // The editor features again through the host's session (D85), while the editor's library
  // client remains: on workers of its own, started once the kit's have stopped (a remote may
  // run one jail at a time), which the session initializes as a page does (D84).
  await checkSession(
    async () => {
      const fresh = chosen.map((c) => ({ ...c, node: c.start() }));
      const stop = async () => {
        await Promise.all(fresh.map((s) => s.node.terminate()));
      };
      try {
        await Promise.all(fresh.map((s) => s.node.ready));
      } catch (error) {
        await stop();
        throw error;
      }
      const { router, ended, fallen } = connect(fresh);
      return {
        channel: router,
        ended: ended("lsp"),
        fallen,
        close: async () => {
          router.close();
          await stop();
        },
      };
    },
    named,
    manifest,
    options,
    note,
    label,
  );
}

/**
 * Check 8 (D113): the workers that serve `outputs` started alone. A host runs Run with no
 * language server, so what a package's outputs need from its other workers shows here: the
 * first example's outputs answer, and what Run prints equals its `expected` file, if it has one for all of it. A package
 * whose every worker serves `outputs` has nothing to add.
 */
async function checkOutputsAlone(
  dir: string,
  manifest: Manifest,
  chosen: { worker: Manifest["workers"][number]; start: () => NodeWorker }[],
  label: string,
  options: KitOptions,
  note: (check: string, ok: boolean, message?: string) => void,
): Promise<void> {
  const serving = workersFor(manifest, ["outputs"]);
  const alone = chosen.filter((_, i) => serving.includes(i));
  const example = manifest.examples[0];
  if (alone.length === chosen.length || manifest.outputs.length === 0 || !example) return;
  const at = (check: string) => `${label}: outputs alone: ${check}`;
  const patience = options.patienceMs ?? 60_000;
  const started = alone.map((c) => ({ ...c, node: c.start() }));
  try {
    try {
      await Promise.all(started.map((s) => s.node.ready));
    } catch (error) {
      note(at("start"), false, traceOf(error));
      return;
    }
    const { router, fallen } = connect(started);
    const client = new Client(router);
    const streamed = new Map<string | number, Item[]>();
    client.onNotification(METHOD.items.name, (p) => {
      const params = streamedItems(p);
      if (!params) return;
      const list = streamed.get(params.request) ?? [];
      for (const raw of params.items) {
        const item = checkItem(raw);
        if (typeof item !== "string") list.push(item);
      }
      streamed.set(params.request, list);
    });
    try {
      await client.request(
        "initialize",
        {
          processId: null,
          rootUri: null,
          locale: "en",
          capabilities: clientCapabilities(),
        },
        { timeoutMs: patience },
      ).result;
      client.notify("initialized", {});
      const read = (path: string | undefined) =>
        path === undefined ? Promise.resolve(undefined) : readFile(join(dir, path), "utf8");
      const { doc, given, beside } = await exampleSent(dir, manifest, example);
      const stdin = await read(inputOf(example)?.path);
      const uri = `playground:///conformance/outputs-alone${manifest.extensions[0] ?? ""}`;
      client.notify(METHOD.documentContext.name, { ...beside, textDocument: { uri, version: 1 } });
      client.notify("textDocument/didOpen", {
        textDocument: {
          uri,
          languageId: manifest.languageId ?? manifest.id,
          version: 1,
          text: doc.text,
        },
      });
      let printed = "";
      let ran = true;
      for (const output of manifest.outputs.filter((o) => o.triggers.includes("run"))) {
        const pending = client.request<ProduceResult>(
          METHOD.produce.name,
          {
            output: output.id,
            textDocument: { uri },
            trigger: "run",
            ...inputsOf(output, stdin, example.argv),
            ...given,
          },
          { timeoutMs: patience },
        );
        try {
          const result = await pending.result;
          const items = [...(streamed.get(pending.id) ?? [])];
          for (const raw of result.items ?? []) {
            const item = checkItem(raw);
            if (typeof item !== "string") items.push(item);
          }
          printed += itemsToText(items);
          if (result.status !== statusOf(example, output.id)) ran = false;
        } catch (error) {
          ran = false;
          note(at(`${output.id} on ${example.name}`), false, String(error));
        }
      }
      // With `update` the file is written anew, from what the whole package prints.
      const expected =
        options.update === undefined
          ? await read(new Map(expectedFiles(example)).get(undefined))
          : undefined;
      const same = expected === undefined || printed === expected;
      note(
        at(`Run on ${example.name}`),
        ran && same,
        ran && same
          ? undefined
          : ran
            ? `printed ${JSON.stringify(printed)}, expected ${JSON.stringify(expected)}`
            : "an output did not answer as the example says",
      );
      await client.request("shutdown", undefined, { timeoutMs: patience }).result.catch(() => {});
      for (const { id, why } of fallen()) note(at(`worker ${id}`), false, why);
    } catch (error) {
      note(at("initialize"), false, String(error));
    } finally {
      client.close();
      router.close();
    }
  } finally {
    await Promise.all(started.map((s) => s.node.terminate()));
  }
}
