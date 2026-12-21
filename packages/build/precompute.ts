/**
 * Outputs computed at build time (docs/plan.md D41): for each
 * `<paidia-playground precompute>` in a built site's HTML, runs its code once
 * under Node.js, with the package's own workers (`startPackage` of the conformance kit,
 * D155; through a remote with `remote`), and writes the outputs into the element as
 * `<template data-outputs>{ "<output>": [items…] }</template>` and a static copy
 * of each in a slotted `<div class="pg-static-output">`, as `renderStatic` writes it (D86), so
 * the box does not grow when the element mounts. The element shows them as seeded outputs at once, before any engine downloads; a
 * reader's Run replaces them. Nothing runs in the reader's browser by itself
 * (D5).
 *
 * An image of pixels among the items (D168) is in the copy as a file of the site, named by the hash
 * of its bytes in `paidia-images/` at the site's root, and written once however many pages show it.
 *
 * An element's `depends-on` names elements of the same page (by `id`) whose
 * documents come before its own, as in the editor (`composeChain`, D92).
 *
 * Its `<template data-after>` is hidden text after the code, in the document as the editor
 * composes it, and each `<template data-file="<path>">` a file beside the code (D96, D152). A
 * worker that names the feature `files` is sent each file and the text after the code as context
 * of the roles `file` and `after`, as the element sends them. An element with a file whose
 * package's workers do not name `files`, or whose path is not relative, fails the build, naming
 * the page and the playground.
 *
 * The playgrounds of a page that name one `session` (D98) run in one environment, in document
 * order (`precompute-session.ts`, D176).
 *
 * Outputs that run on Run or on change are produced; demand outputs, which
 * need the reader's selection, are not. An output that fails, or one of whose
 * steps takes longer than `timeoutMs`, is left out (and its workers started
 * again for the next).
 *
 *   node packages/build/precompute.ts <site-dir> <playgrounds-dir>
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { dedent } from "../core/dedent.ts";
import type { PackageClient, Produced, RemoteOptions } from "../conformance/index.ts";
import { type ChainPart, composeChain, dependencyOrder } from "../data/chain.ts";
import { type ItemsHtmlOptions, itemsToHtml } from "../data/items-html.ts";
import type { SiblingFile } from "../data/notes.ts";
import { documentHash } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import {
  applyItems,
  type ContextFile,
  type Item,
  isFilePath,
  keepsSession,
  PlaygroundError,
  type ProduceParams,
  workerFeatures,
} from "../protocol/index.ts";
import { templateJson } from "../static/index.ts";
import { Packages, PrecomputeError } from "./packages.ts";
import {
  type ComputeSession,
  type InSession,
  errorOf,
  type PageCell,
  pageSessions,
  type Ran,
  type SessionCell,
  type SessionOutputs,
  Sessions,
  sessionOf,
} from "./precompute-session.ts";

export type { ComputeSession, SessionCell, SessionOutputs };

export type Outputs = Record<string, Item[]>;

export interface PrecomputeOptions {
  /** The built playgrounds directory (`packages.playgrounds`): its index.json and packages. */
  playgrounds: string;
  /**
   * How long a package's workers may take to start, and each step of one output as on a page, in
   * ms (default 60 s).
   */
  timeoutMs?: number;
  /**
   * The remote every package's workers run through (`startPackage`'s `remote`), none in this
   * process: a worker with no browser variant runs only so.
   */
  remote?: RemoteOptions;
  /** Where to say what could not be computed (default `console.warn`). */
  warn?: (message: string) => void;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text an element's HTML holds, as `textContent` gives it (a template's text is not). */
export function textOf(html: string): string {
  return html
    .replace(/\r\n?/g, "\n")
    .replace(/<template\b[\s\S]*?<\/template>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        // Outside Unicode, as in an HTML parser: U+FFFD (String.fromCodePoint would throw).
        return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
          ? String.fromCodePoint(code)
          : "�";
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    });
}

/** Outputs as a template's text: JSON with nothing the HTML parser reads as markup. */
export function outputsTemplate(outputs: Outputs): string {
  const json = JSON.stringify(outputs)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return `<template data-outputs>${json}</template>`;
}

/**
 * The static copy of each output (D86): `<div slot="output-<id>" class="pg-static-output">`, which
 * the pane's slot shows until the items arrive, so the playground does not grow when it mounts.
 * An output the page already has a copy of keeps it.
 */
function outputCopies(outputs: Outputs, inner: string, options: ItemsHtmlOptions): string {
  let copies = "";
  for (const [output, items] of Object.entries(outputs)) {
    const id = output.replace(/[^a-z0-9-]/g, "");
    if (new RegExp(`\\sslot\\s*=\\s*["']?output-${id}["'\\s>]`, "i").test(inner)) continue;
    copies += `<div slot="output-${id}" class="pg-static-output">${itemsToHtml(items, options)}</div>`;
  }
  return copies;
}

const ELEMENT = /<paidia-playground\b([^>]*)>([\s\S]*?)<\/paidia-playground>/gi;

/** A child template's text, as the element reads it (`data-prelude`, `data-setup`). */
function templateText(inner: string, role: string): string | undefined {
  const found = new RegExp(`<template\\s+data-${role}\\b[^>]*>([\\s\\S]*?)</template>`, "i").exec(
    inner,
  );
  return found ? dedent(textOf(found[1] ?? "")) || undefined : undefined;
}

/** What an element's document is made of, and the files beside its code. */
export interface ElementParts extends ChainPart {
  /** Its `<template data-file="<path>">` children, in order (D96). */
  files?: SiblingFile[];
}

/**
 * What an element's document is made of: its setup and prelude templates, its
 * code and the text after it, and the files beside it. The package's manifest
 * composes the document (`composeChain`, D49, D67, D152), as the element's
 * editor does.
 */
export function partsOf(inner: string): ElementParts {
  const setup = templateText(inner, "setup");
  const prelude = templateText(inner, "prelude");
  const after = templateText(inner, "after");
  const files = fileTemplates(inner);
  return {
    ...(setup ? { setup } : {}),
    ...(prelude ? { prelude } : {}),
    code: dedent(textOf(inner)),
    ...(after ? { after } : {}),
    ...(files.length > 0 ? { files } : {}),
  };
}

/** The `<template data-file="<path>">` children of an element: each a path and its text (D96). */
function fileTemplates(inner: string): SiblingFile[] {
  const found: SiblingFile[] = [];
  for (const m of inner.matchAll(
    /<template\s+data-file\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/template>/gi,
  ))
    found.push({ name: textOf(m[1] ?? ""), text: textOf(m[2] ?? "") });
  return found;
}

const attr = (attrs: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
    .exec(attrs)
    ?.slice(1)
    .find((v) => v !== undefined);

/** A cell the playground builds on (`depends-on`, D92): its language as written, and its parts. */
export interface Used {
  language: string;
  parts: ElementParts;
}

/** The parts of a playground that one building on it has in its document: not the text after its code. */
export const asUsed = ({ after: _, ...parts }: ElementParts): ElementParts => parts;

/** What `precomputePage` runs playgrounds with; a `Precomputer` is one. */
export interface PageRunner {
  /** The outputs of a playground that names no session: its parts, after what it builds on. */
  compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ): Promise<Outputs | undefined>;
  /** The outputs of the playgrounds that name one session, run together. */
  session: ComputeSession;
}

/** `precomputePage`'s options. */
export interface PageOptions extends ItemsHtmlOptions {
  /** What messages call the page. */
  page?: string;
}

/** Each output's items, by its id. */
const itemsOf = (snapshots: readonly OutputSnapshot[]): Outputs =>
  Object.fromEntries(snapshots.map((s) => [s.output, s.items]));

/**
 * The page with each `<paidia-playground precompute>` given its outputs, by
 * `run.compute(language, parts, uses)`: the element's setup, prelude and code,
 * which the language's manifest composes into a document, after the documents
 * of the elements of the page that its `depends-on` names (`uses`, in
 * dependency order, each once; D92). Elements that have outputs already, or
 * for which `run` gives none, stay as they are. An element whose
 * dependencies cannot be ordered (a cycle, an id no element has) stays as it
 * is, and `problem` hears why. `options` are also for the copies (`itemsToHtml`): without its
 * `imageUrl`, an image of pixels is its `alt` there.
 *
 * The elements that name one `session` are computed together, by `run.session`. Theirs are
 * written as snapshots, whose hash of the document tells the element that a changed cell's outputs
 * are stale.
 */
export async function precomputePage(
  html: string,
  run: PageRunner,
  problem: (message: string) => void = () => {},
  options: PageOptions = {},
): Promise<string> {
  interface Cell extends PageCell {
    deps: string[];
  }
  const say = (message: string) =>
    problem(`precompute: ${options.page === undefined ? "" : `${options.page}: `}${message}`);
  const cells = [...html.matchAll(ELEMENT)].map((match, n): [RegExpMatchArray, Cell] => {
    const [, attrs = "", inner = ""] = match;
    const id = attr(attrs, "id");
    const language = attr(attrs, "language");
    return [
      match,
      {
        id,
        name: `playground ${id ? `"${id}"` : `#${n + 1}`}`,
        language,
        deps: (attr(attrs, "depends-on") ?? "").split(/\s+/).filter(Boolean),
        parts: partsOf(inner),
        session: attr(attrs, "session"),
        scope: attr(attrs, "scope"),
        wanted:
          /\sprecompute(\s|=|$)/i.test(attrs) &&
          !!language &&
          !/<template\s+data-outputs/i.test(inner),
      },
    ];
  });
  const byId = new Map<string, Cell>();
  for (const [, cell] of cells) if (cell.id !== undefined) byId.set(cell.id, cell);
  const orderOf = (cell: Cell) =>
    dependencyOrder<Cell>(cell, (c) => c.deps.map((d) => byId.get(d) ?? d), {
      name: (c) => c.id ?? "this playground",
    });
  const inSessions = await pageSessions(
    cells.map(([, cell]) => cell),
    orderOf,
    (name, given, hear) => run.session(name, given, hear),
    say,
  );
  let out = "";
  let at = 0;
  const write = (match: RegExpMatchArray, template: string, outputs: Outputs) => {
    const end = (match.index ?? 0) + match[0].length - "</paidia-playground>".length;
    out += html.slice(at, end) + template + outputCopies(outputs, match[2] ?? "", options);
    at = end;
  };
  for (const [match, cell] of cells) {
    const language = cell.language;
    if (!cell.wanted || !language) continue;
    if (sessionOf(cell) !== undefined) {
      const shown = inSessions.get(cell);
      if (shown)
        write(match, `<template data-outputs>${templateJson(shown)}</template>`, itemsOf(shown));
      continue;
    }
    const chain = orderOf(cell);
    if ("failure" in chain) {
      say(chain.failure.message);
      continue;
    }
    const uses = chain.order.slice(0, -1).map((c) => ({
      language: c.language ?? language,
      parts: c.parts,
    }));
    let outputs: Outputs | undefined;
    try {
      outputs = await run.compute(language, cell.parts, uses);
    } catch (error) {
      if (error instanceof PrecomputeError)
        throw new PrecomputeError(`${cell.name}: ${error.message}`);
      throw error;
    }
    if (!outputs || Object.keys(outputs).length === 0) continue;
    write(match, outputsTemplate(outputs), outputs);
  }
  return out + html.slice(at);
}

let documents = 0;

/** What a run sends beside the document it names. */
type Sent = Pick<ProduceParams, "firstLine" | "context" | "session">;

/**
 * Every Run and change output of the document `code` in `pkg`; throws if one timed out (the workers
 * are then spent). An output that keeps a session runs with `kept` where the playground is in one,
 * alone with `only`.
 */
async function outputsOf(
  pkg: PackageClient,
  code: string,
  timeoutMs: number,
  warn: (m: string) => void,
  sent: Sent,
  kept?: { sent: Sent; only: boolean },
): Promise<Ran> {
  const { manifest } = pkg;
  const uri = pkg.open(code, {
    uri: `playground:///precompute/${++documents}${manifest.extensions[0] ?? ""}`,
  });
  const documentIs = documentHash(code);
  const outputs: OutputSnapshot[] = [];
  let failed: string | undefined;
  try {
    for (const output of manifest.outputs) {
      const trigger = output.triggers.includes("run")
        ? "run"
        : output.triggers.includes("change")
          ? "change"
          : undefined;
      if (!trigger) continue;
      const inSession = kept !== undefined && trigger === "run" && keepsSession(output);
      if (kept?.only && !inSession) continue;
      const given = inSession ? kept.sent : sent;
      let done: Produced;
      try {
        done = await pkg.produce(
          { output: output.id, textDocument: { uri }, trigger, ...given },
          { timeoutMs },
        );
      } catch (error) {
        const spent = error instanceof PlaygroundError && error.code === "timeout";
        if (!kept || !(inSession || spent)) warn(`${manifest.id}: ${output.id}: ${String(error)}`);
        if (spent) throw error;
        if (inSession)
          failed ??= `${output.id}: ${error instanceof Error ? error.message : String(error)}`;
        continue;
      }
      const shown = applyItems([], done.items);
      if (inSession && done.status === "error") failed ??= errorOf(output.id, shown);
      if (shown.length > 0)
        outputs.push({
          snapshot: 1,
          output: output.id,
          language: manifest.id,
          items: shown,
          status: done.status,
          // Also when it is 0: without it, the page counts the lines of what a playground builds on,
          // which a run in a session was not sent.
          firstLine: given.firstLine ?? 0,
          documentHash: documentIs,
        });
    }
  } finally {
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
  return { outputs, ...(failed === undefined ? {} : { failed }) };
}

/** Computes outputs by language, one package's workers each, kept until `close`. */
export class Precomputer {
  readonly #options: PrecomputeOptions & Required<Pick<PrecomputeOptions, "timeoutMs" | "warn">>;
  readonly #packages: Packages;
  readonly #sessions: Sessions;
  /** Results by language and code: a block twice on a site is run once. */
  readonly #done = new Map<string, Promise<OutputSnapshot[] | undefined>>();

  constructor(options: PrecomputeOptions) {
    this.#options = { timeoutMs: 60_000, warn: (m) => console.warn(m), ...options };
    this.#packages = new Packages(this.#options);
    this.#sessions = new Sessions({
      packages: this.#packages,
      warn: this.#options.warn,
      run: (pkg, parts, uses, inSession) => this.#run(pkg, parts, uses, inSession),
      alone: (language, parts, uses) => this.#alone(language, parts, uses),
    });
  }

  /**
   * The outputs of a playground's parts in `language`, composed as its
   * manifest says, or undefined if the language is missing or fails.
   */
  async compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[] = [],
  ): Promise<Outputs | undefined> {
    const outputs = await this.#alone(language, parts, uses);
    return outputs && itemsOf(outputs);
  }

  /**
   * The outputs of the playgrounds of one page that name the session `name`, in document order: run
   * in one environment, as a reader who presses Run on each in turn runs them (D176). One whose
   * outputs are not wanted, or that comes after one that failed, has none; `problem` hears of a
   * failure, and of a package that keeps no session.
   */
  session(
    name: string,
    cells: readonly SessionCell[],
    problem: (message: string) => void = this.#options.warn,
  ): Promise<SessionOutputs> {
    return this.#sessions.compute(name, cells, problem);
  }

  /** The outputs of a playground that shares nothing with another, computed once. */
  #alone(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ): Promise<OutputSnapshot[] | undefined> {
    const key = `${language}\0${JSON.stringify([parts, uses])}`;
    let done = this.#done.get(key);
    if (!done) {
      done = this.#compute(language, parts, uses);
      this.#done.set(key, done);
    }
    return done;
  }

  async #compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ): Promise<OutputSnapshot[] | undefined> {
    const { warn } = this.#options;
    const entry = await this.#packages.entry(language);
    if (!entry) {
      warn(`precompute: no package for ${language}`);
      return undefined;
    }
    // A cell builds only on cells of its own package (D92).
    const other = await this.#packages.stranger(
      entry,
      uses.map((u) => u.language),
    );
    if (other !== undefined) {
      warn(`precompute: a ${other} cell cannot be used by a ${language} cell`);
      return undefined;
    }
    try {
      const pkg = await this.#packages.start(entry);
      const { outputs } = await this.#run(
        pkg,
        parts,
        uses.map((u) => u.parts),
      );
      return outputs;
    } catch (error) {
      if (error instanceof PrecomputeError) throw error;
      warn(`precompute: ${entry.id}: ${String(error)}`);
      this.#packages.drop(entry.id);
      return undefined;
    }
  }

  /**
   * One playground's run: the documents it builds on, then its own, as its manifest composes them.
   * The text after the code of one it builds on is no part of them, as on the page (D152).
   */
  async #run(
    pkg: PackageClient,
    parts: ElementParts,
    built: readonly ElementParts[],
    inSession?: InSession,
  ): Promise<Ran> {
    const uses = built.map(asUsed);
    const { timeoutMs, warn } = this.#options;
    const { manifest } = pkg;
    for (const file of parts.files ?? [])
      if (!isFilePath(file.name))
        throw new PrecomputeError(
          `a file beside the code is named ${JSON.stringify(file.name)}, no relative path`,
        );
    const takes = workerFeatures(pkg.initialized).includes("files");
    if (parts.files && !takes)
      throw new PrecomputeError(
        `it has files beside the code, and the workers of ${manifest.id} do not name the feature "files"`,
      );
    // As the element sends them (D152): each file, then the text after the code.
    const files: ContextFile[] = takes
      ? [
          ...(parts.files ?? []).map((f) => ({ ...f, role: "file" as const })),
          ...(parts.after
            ? [{ name: "after", text: parts.after.replace(/\n$/, ""), role: "after" as const }]
            : []),
        ]
      : [];
    const sent = (firstLine: number, context: ContextFile[]): Sent => ({
      ...(firstLine > 0 ? { firstLine } : {}),
      ...(context.length > 0 ? { context } : {}),
    });
    const { text, firstLine } = composeChain([...uses, parts], manifest);
    const plain = sent(firstLine, files);
    if (!inSession) return outputsOf(pkg, text, timeoutMs, warn, plain);
    // What ran in the session is not sent again (D145): the run's text is the rest.
    const { session, left, ran, only } = inSession;
    const rest = ran ? composeChain([...left.map(asUsed), parts], manifest) : undefined;
    const kept = rest
      ? sent(rest.firstLine, [{ name: "run", text: rest.text, role: "document" }, ...files])
      : plain;
    return outputsOf(pkg, text, timeoutMs, warn, plain, { sent: { ...kept, session }, only });
  }

  async close(): Promise<void> {
    await this.#packages.close();
  }
}

/** Where the images of a site's copies are, from its root (D168). */
const IMAGES = "paidia-images";

/** Every `.html` file under `site`, `<paidia-playground precompute>` given its outputs. */
export async function precomputeSite(
  site: string,
  options: PrecomputeOptions,
): Promise<{ pages: number; playgrounds: number }> {
  const warn = options.warn ?? ((m: string) => console.warn(m));
  const precomputer = new Precomputer({ ...options, warn });
  const written = new Set<string>();
  let pages = 0;
  let playgrounds = 0;
  try {
    const entries = await readdir(site, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
      const file = join(entry.parentPath, entry.name);
      const html = await readFile(file, "utf8");
      if (!/<paidia-playground\b[^>]*\sprecompute/i.test(html)) continue;
      let filled = 0;
      /** The page's images, by file name: relative URLs, as the site's own base is not known here. */
      const images = new Map<string, Uint8Array>();
      const directory = relative(dirname(file), join(site, IMAGES)).split(sep).join("/");
      const imageUrl: ItemsHtmlOptions["imageUrl"] = ({ kind, base64 }) => {
        const bytes = Buffer.from(base64, "base64");
        const hash = createHash("sha256").update(bytes).digest("hex");
        const name = `${hash}.${kind.slice("image/".length)}`;
        images.set(name, bytes);
        return `${directory}/${name}`;
      };
      const next = await precomputePage(
        html,
        {
          compute: async (language, parts, uses) => {
            const outputs = await precomputer.compute(language, parts, uses);
            if (outputs) filled++;
            return outputs;
          },
          session: async (name, cells, problem) => {
            const outputs = await precomputer.session(name, cells, problem);
            filled += outputs.filter((o) => o !== undefined && o.length > 0).length;
            return outputs;
          },
        },
        warn,
        { page: file, imageUrl },
      ).catch((error: unknown) => {
        throw error instanceof PrecomputeError
          ? new PrecomputeError(`${file}: ${error.message}`)
          : error;
      });
      if (filled > 0) {
        for (const [name, bytes] of images) {
          if (written.has(name)) continue;
          await mkdir(join(site, IMAGES), { recursive: true });
          await writeFile(join(site, IMAGES, name), bytes);
          written.add(name);
        }
        await writeFile(file, next);
        pages++;
        playgrounds += filled;
      }
    }
  } finally {
    await precomputer.close();
  }
  return { pages, playgrounds };
}

if (import.meta.main) {
  const [site, playgrounds] = process.argv.slice(2);
  if (!site || !playgrounds) {
    console.error("usage: precompute.ts <site-dir> <playgrounds-dir>");
    process.exit(2);
  }
  const { pages, playgrounds: n } = await precomputeSite(site, { playgrounds });
  console.log(`precomputed ${n} playgrounds on ${pages} pages`);
}
