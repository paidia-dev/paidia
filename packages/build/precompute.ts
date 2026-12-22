/**
 * Outputs computed at build time (docs/plan.md D41): for each
 * `<paidia-playground precompute>` in a built site's HTML, runs its code once
 * under Node.js, with the package's own workers (`startPackage` of the conformance kit,
 * D155; through a remote with `remote`), and writes the outputs into the element as
 * `<template data-outputs>`, a list of snapshots, and a static copy of each in a slotted
 * `<div class="pg-static-output">`, as `renderStatic` writes them (D86; of a group the element shows
 * first, one copy with its sections, D174), so the box does not grow when the element mounts. The
 * element shows them as seeded outputs at once, before any engine downloads; a reader's Run replaces
 * them. Nothing runs in the reader's browser by itself (D5). A snapshot has the hash of the document
 * it was computed from, by which an edit marks it stale.
 *
 * An image of pixels among the items (D168) is in the copy as a file of the site, named by the hash
 * of its bytes in `paidia-images/` at the site's root, and written once however many pages show it.
 *
 * An element's `depends-on` names elements of the same page (by `id`) whose
 * documents come before its own, as in the editor (`composeChain`, D92).
 *
 * With `notes`, its `<template data-after>` is hidden text after the code, in the document as the
 * editor composes it, and each `<template data-file="<path>">` a file beside the code (D96, D152). A
 * worker that names the feature `files` is sent each file and the text after the code as context
 * of the roles `file` and `after`, as the element sends them. An element with a file whose
 * package's workers do not name `files`, or whose path is not relative, fails the build, naming
 * the page and the playground.
 *
 * Its `<template data-tests>` goes with every run as context of the role `tests`, as the page sends
 * it: no part of the document or of its hash, and nothing a playground that builds on it gets.
 *
 * Its `argv` and `<template data-stdin>` go to the outputs that take them, as the page's Run sends
 * them (D91, D152). `page.ts` reads the page.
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
import type { PackageClient, Produced, RemoteOptions } from "../conformance/index.ts";
import { type ChainDocument, composeChain, contextFor } from "../data/chain.ts";
import type { ItemsHtmlOptions } from "../data/items-html.ts";
import { documentHash } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { type DeclaredOutputs, outputCopies } from "../data/static-outputs.ts";
import {
  applyItems,
  type ContextFile,
  isFilePath,
  keepsSession,
  PlaygroundError,
  type ProduceParams,
  workerFeatures,
} from "../protocol/index.ts";
import { templateJson } from "../static/index.ts";
import { Packages, PrecomputeError } from "./packages.ts";
import {
  chainsOf,
  type ElementParts,
  type PagePlayground,
  playgroundsOf,
  type Used,
} from "./page.ts";
import {
  type InSession,
  errorOf,
  isWanted,
  pageSessions,
  type Ran,
  type SessionCell,
  type SessionOutputs,
  Sessions,
  sessionOf,
} from "./precompute-session.ts";

export type { ElementParts, SessionCell, SessionOutputs, Used };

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

/** What `precomputePage` runs playgrounds with; a `Precomputer` is one. */
export interface PageRunner {
  /** The outputs of a playground that names no session: its parts, after what it builds on. */
  compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ): Promise<readonly OutputSnapshot[] | undefined>;
  /** The outputs of the playgrounds that name the session `name`, run together. */
  session(
    name: string,
    cells: readonly SessionCell[],
    problem: (message: string) => void,
  ): Promise<SessionOutputs>;
  /**
   * What the package of a language declares of its outputs; without it, a group the element shows
   * first has a copy of each output instead of its own (D174).
   */
  declared?(language: string): Promise<DeclaredOutputs | undefined>;
}

/**
 * The page with each `<paidia-playground precompute>` given its outputs, by
 * `run.compute(language, parts, uses)`: the element's setup, prelude and code,
 * which the language's manifest composes into a document, after the documents
 * of the elements of the page that its `depends-on` names (`uses`, in
 * dependency order, each once; D92). Elements that have outputs already, or
 * for which `run` gives none, stay as they are. An element that cannot be read, or whose
 * dependencies cannot be ordered (a cycle, an id no element has), stays as it
 * is, and `problem` hears why. `options.page` is what messages call the page; the others are for
 * the copies (`itemsToHtml`): without `imageUrl`, an image of pixels is its `alt` there.
 *
 * The elements that name one `session` are computed together, by `run.session`.
 */
export async function precomputePage(
  html: string,
  run: PageRunner,
  problem: (message: string) => void = () => {},
  options: ItemsHtmlOptions & { page?: string } = {},
): Promise<string> {
  const say = (message: string) =>
    problem(`precompute: ${options.page === undefined ? "" : `${options.page}: `}${message}`);
  const page = playgroundsOf(html);
  const chainOf = chainsOf(page);
  const inSessions = await pageSessions(
    page,
    chainOf,
    (name, cells, hear) => run.session(name, cells, hear),
    say,
  );
  let out = "";
  let at = 0;
  const write = async (
    { to, slots, language, attributes }: PagePlayground,
    outputs: readonly OutputSnapshot[] | undefined,
  ) => {
    if (!outputs || outputs.length === 0) return;
    out += `${html.slice(at, to)}<template data-outputs>${templateJson(outputs)}</template>`;
    out += outputCopies(outputs, {
      ...options,
      declared: language === undefined ? undefined : await run.declared?.(language),
      tabs: attributes.get("tabs"),
      has: (name) => slots.has(`output-${name}`),
    });
    at = to;
  };
  for (const playground of page) {
    if (!isWanted(playground)) continue;
    if (sessionOf(playground) !== undefined) {
      await write(playground, inSessions.get(playground));
      continue;
    }
    const { name, language, parts } = playground;
    const chain = chainOf(playground);
    if ("failure" in chain || language === undefined) {
      say(`${name}: ${"failure" in chain ? chain.failure : playground.unread}`);
      continue;
    }
    try {
      await write(playground, await run.compute(language, parts, chain.uses));
    } catch (error) {
      if (error instanceof PrecomputeError) throw new PrecomputeError(`${name}: ${error.message}`);
      throw error;
    }
  }
  return out + html.slice(at);
}

let documents = 0;

/** What a run sends beside the document it names. */
type Sent = Pick<ProduceParams, "firstLine" | "context" | "session">;

/**
 * Every Run and change output of `document` in `pkg`, told with `files`; throws if one timed out (the
 * workers are then spent). The input goes to the outputs that take it. An output that keeps a session runs
 * with `kept` where the playground is in one, alone with `only`.
 */
async function outputsOf(
  pkg: PackageClient,
  document: ChainDocument,
  timeoutMs: number,
  warn: (m: string) => void,
  { stdin, argv, files }: Pick<ElementParts, "argv" | "stdin" | "files">,
  sent: Sent,
  kept?: { sent: Sent; only: boolean },
): Promise<Ran> {
  const { manifest } = pkg;
  const uri = pkg.open(document.text, {
    uri: `playground:///precompute/${++documents}${manifest.extensions[0] ?? ""}`,
    context: contextFor(document, files),
  });
  const documentIs = documentHash(document.text);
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
      const takes = output.takes ?? [];
      const given = {
        ...(inSession ? kept.sent : sent),
        ...(stdin !== undefined && takes.includes("stdin") ? { stdin } : {}),
        ...(argv !== undefined && takes.includes("argv") ? { argv } : {}),
      };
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
      alone: (language, parts, uses) => this.compute(language, parts, uses),
    });
  }

  /**
   * The outputs of a playground's parts in `language`, composed as its manifest says, or undefined
   * if the language is missing or fails: computed once, however often the site has them.
   */
  compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[] = [],
  ): Promise<readonly OutputSnapshot[] | undefined> {
    const key = `${language}\0${JSON.stringify([parts, uses])}`;
    let done = this.#done.get(key);
    if (!done) {
      done = this.#compute(language, parts, uses);
      this.#done.set(key, done);
    }
    return done;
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

  /** What the package of `language` declares of its outputs: read, its workers stay as they are. */
  async declared(language: string): Promise<DeclaredOutputs | undefined> {
    const entry = await this.#packages.entry(language);
    return entry && (await this.#packages.manifest(entry));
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

  /** One playground's run: the documents it builds on, then its own, as its manifest composes them. */
  async #run(
    pkg: PackageClient,
    parts: ElementParts,
    uses: readonly ElementParts[],
    inSession?: InSession,
  ): Promise<Ran> {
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
    // The tests first, as the element sends them, whatever the output is.
    const tests: ContextFile[] = parts.tests
      ? [{ name: "tests", text: parts.tests, role: "tests" }]
      : [];
    const sent = (firstLine: number, beside: ContextFile[]): Sent => {
      const context = [...tests, ...beside];
      return {
        ...(firstLine > 0 ? { firstLine } : {}),
        ...(context.length > 0 ? { context } : {}),
      };
    };
    const document = composeChain([...uses, parts], manifest);
    const plain = sent(document.firstLine, files);
    if (!inSession) return outputsOf(pkg, document, timeoutMs, warn, parts, plain);
    // What ran in the session is not sent again (D145): the run's text is the rest.
    const { session, left, ran, only } = inSession;
    const rest = ran ? composeChain([...left, parts], manifest) : undefined;
    const kept = rest
      ? sent(rest.firstLine, [{ name: "run", text: rest.text, role: "document" }, ...files])
      : plain;
    return outputsOf(pkg, document, timeoutMs, warn, parts, plain, {
      sent: { ...kept, session },
      only,
    });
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
      if (!/<paidia-playground\b[\s\S]*?\sprecompute/i.test(html)) continue;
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
            if (outputs && outputs.length > 0) filled++;
            return outputs;
          },
          session: async (name, cells, problem) => {
            const outputs = await precomputer.session(name, cells, problem);
            filled += outputs.filter((o) => o !== undefined && o.length > 0).length;
            return outputs;
          },
          declared: (language) => precomputer.declared(language),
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
