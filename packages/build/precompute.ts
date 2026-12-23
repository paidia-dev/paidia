/**
 * Outputs computed at build time (docs/plan.md D41): the step `outputs` of `paidia pages`
 * (`pages.ts`, D195). For each `<paidia-playground precompute>` of a page it runs the code once with
 * the package's own workers, and writes the outputs into the element as
 * `<template data-outputs>`, a list of snapshots, and a static copy of each in a slotted
 * `<div class="pg-static-output">`, as `renderStatic` writes them (D86; of a group the element shows
 * first, one copy with its sections, D174), so the box does not grow when the element mounts. The
 * element shows them as seeded outputs at once, before any engine downloads; a reader's Run replaces
 * them. Nothing runs in the reader's browser by itself (D5). A snapshot has the hash of the document
 * it was computed from, by which an edit marks it stale.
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
 * steps takes longer than the limit, is left out (and its workers started
 * again for the next).
 */
import type { PackageClient, Produced } from "../conformance/index.ts";
import { type ChainDocument, composeChain, contextFor } from "../data/chain.ts";
import type { ItemsHtmlOptions } from "../data/items-html.ts";
import { documentHash } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { type DeclaredOutputs, outputCopies } from "../data/static-outputs.ts";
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
import { held, type Hears, hearing, inOrder, PageError, Packages } from "./packages.ts";
import { chainsOf, type ElementParts, playgroundsOf, type Used } from "./page.ts";
import {
  type InSession,
  errorOf,
  isWanted,
  pageSessions,
  type SessionCell,
  type SessionOutputs,
  Sessions,
  sessionOf,
} from "./precompute-session.ts";

/** How one output of a run ended. */
export interface Ended {
  output: string;
  /** Undefined for one that did not end: refused, past the limit, its worker gone. `why` says it. */
  status?: Produced["status"];
  why?: string;
  /** What it shows: nothing where it did not end. */
  items: Item[];
}

/** What running a playground gave. */
export interface Ran {
  /** The outputs that show something, as a page holds them. */
  outputs: readonly OutputSnapshot[];
  /** Every output that ran, in the package's order. */
  ended: readonly Ended[];
  /** Why it did not run; in a session, why an output that keeps it failed. */
  failed?: string;
  /** A limit passed: the workers are not to be used again. */
  spent?: true;
}

/** What `precomputePage` runs playgrounds with: a `Precomputer`, or a test's stand-in. */
export interface PageRunner {
  /** Runs a playground that names no session: its parts, after what it builds on. */
  run(language: string, parts: ElementParts, uses: readonly Used[]): Promise<Ran>;
  /** The outputs of the playgrounds that name the session `name`, run together. */
  session(
    name: string,
    cells: readonly SessionCell[],
    hears: Partial<Hears>,
  ): Promise<SessionOutputs>;
  /**
   * What the package of a language declares of its outputs; without it, a group the element shows
   * first has a copy of each output instead of its own (D174).
   */
  declared?(language: string): Promise<DeclaredOutputs | undefined>;
}

/**
 * The page with each `<paidia-playground precompute>` given its outputs, by
 * `runner.run(language, parts, uses)`: the element's setup, prelude and code,
 * which the language's manifest composes into a document, after the documents
 * of the elements of the page that its `depends-on` names (`uses`, in
 * dependency order, each once; D92). Elements that have outputs already, or
 * for which it gives none, stay as they are. So does one that cannot be read, or whose
 * dependencies cannot be ordered (a cycle, an id no element has), and `hears` is told why. The
 * options are for the copies (`itemsToHtml`): without `imageUrl`, an image of pixels is its `alt`
 * there.
 *
 * The elements that name one `session` run together, by `runner.session`.
 */
export async function precomputePage(
  html: string,
  runner: PageRunner,
  hears: Partial<Hears> = {},
  options: ItemsHtmlOptions = {},
): Promise<string> {
  const page = playgroundsOf(html);
  const chainOf = chainsOf(page);
  // Asked for all at once: each package runs in the page's order, and packages side by side.
  // What is said of the sessions comes first.
  const inSessions = pageSessions(page, chainOf, runner, hears);
  const later = held(hears);
  const alone = inOrder(page, later, async (playground, own) => {
    if (!isWanted(playground) || sessionOf(playground) !== undefined) return undefined;
    const { name, language, parts, unread } = playground;
    const chain = chainOf(playground);
    if ("failure" in chain || language === undefined) {
      own.warn(`${name}: ${"failure" in chain ? chain.failure : unread}`);
      return undefined;
    }
    const ran = await hearing(name, own, () => runner.run(language, parts, chain.uses));
    for (const { why } of [{ why: ran?.failed }, ...(ran?.ended ?? [])])
      if (why !== undefined) own.warn(`${name}: ${why}`);
    return ran?.outputs;
  });
  const [sessions, results] = await Promise.all([inSessions, alone]);
  later.say();
  let out = "";
  let at = 0;
  for (const [i, playground] of page.entries()) {
    const outputs = sessions.get(playground) ?? results[i];
    if (!outputs || outputs.length === 0) continue;
    const { to, slots, language, attributes } = playground;
    out += `${html.slice(at, to)}<template data-outputs>${templateJson(outputs)}</template>`;
    out += outputCopies(outputs, {
      ...options,
      declared: language === undefined ? undefined : await runner.declared?.(language),
      tabs: attributes.get("tabs"),
      has: (name) => slots.has(`output-${name}`),
    });
    at = to;
  }
  return out + html.slice(at);
}

let documents = 0;

/** What a run sends beside the document it names. */
type Sent = Pick<ProduceParams, "firstLine" | "context" | "session">;

/** What a message calls an error. */
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Every Run and change output of `document` in `pkg`, told with `files`, up to one that passes the
 * limit (the workers are then spent). The input goes to the outputs that take it. An output that
 * keeps a session runs with `kept` where the playground is in one, alone with `only`.
 */
async function outputsOf(
  pkg: PackageClient,
  document: ChainDocument,
  timeoutMs: number,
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
  const ended: Ended[] = [];
  let failed: string | undefined;
  let spent = false;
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
      const why = `${output.id}: ${messageOf(error)}`;
      ended.push({ output: output.id, why, items: [] });
      spent = error instanceof PlaygroundError && error.code === "timeout";
      if (inSession || (kept && spent)) failed ??= why;
      if (spent) break;
      continue;
    }
    const { status } = done;
    const items = applyItems([], done.items);
    ended.push({ output: output.id, status, items });
    if (inSession && status === "error") failed ??= errorOf(output.id, items);
    if (items.length > 0)
      outputs.push({
        snapshot: 1,
        output: output.id,
        language: manifest.id,
        items,
        status,
        // Also when it is 0: without it, the page counts the lines of what a playground builds on,
        // which a run in a session was not sent.
        firstLine: given.firstLine ?? 0,
        documentHash: documentIs,
      });
  }
  if (!spent) pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return {
    outputs,
    ended,
    ...(failed === undefined ? {} : { failed }),
    ...(spent ? { spent } : {}),
  };
}

/** Runs playgrounds by language, on one package's workers each. */
export class Precomputer implements PageRunner {
  readonly #timeoutMs: number;
  readonly #packages: Packages;
  readonly #sessions: Sessions;
  /** Results by language and code: a block twice on a site is run once. */
  readonly #done = new Map<string, Promise<Ran>>();

  /** `from`: packages of its own over a playgrounds directory, or those that others use too. */
  constructor(from: Packages | { playgrounds: string }, timeoutMs = 60_000) {
    this.#timeoutMs = timeoutMs;
    this.#packages = from instanceof Packages ? from : new Packages({ ...from, timeoutMs });
    this.#sessions = new Sessions({
      packages: this.#packages,
      run: (pkg, parts, uses, inSession) => this.#run(pkg, parts, uses, inSession),
      alone: (language, parts, uses) => this.run(language, parts, uses),
    });
  }

  /** The outputs of a playground's parts in `language` that show something. */
  async compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[] = [],
  ): Promise<readonly OutputSnapshot[]> {
    return (await this.run(language, parts, uses)).outputs;
  }

  /**
   * Runs a playground's parts in `language`, composed as its manifest says: once, however often the
   * site has them. Rejects with `NoWorkers` where no workers run them here, and with a `PageError`
   * for a playground that cannot run as it is written.
   */
  run(language: string, parts: ElementParts, uses: readonly Used[]): Promise<Ran> {
    const key = `${language}\0${JSON.stringify([parts, uses])}`;
    let done = this.#done.get(key);
    if (!done) {
      done = this.#alone(language, parts, uses);
      this.#done.set(key, done);
    }
    return done;
  }

  /**
   * The outputs of the playgrounds of one page that name the session `name`, in document order: run
   * in one environment, as a reader who presses Run on each in turn runs them (D176). One whose
   * outputs are not wanted, or that comes after one that failed, has none; `hears` is told of a
   * failure, and of a package that keeps no session.
   */
  session(
    name: string,
    cells: readonly SessionCell[],
    hears: Partial<Hears> = {},
  ): Promise<SessionOutputs> {
    return this.#sessions.compute(name, cells, hears);
  }

  /** What the package of `language` declares of its outputs: read, its workers stay as they are. */
  async declared(language: string): Promise<DeclaredOutputs | undefined> {
    const entry = await this.#packages.find(language);
    return entry && (await this.#packages.manifest(entry));
  }

  async #alone(language: string, parts: ElementParts, uses: readonly Used[]): Promise<Ran> {
    const packages = this.#packages;
    const entry = await packages.entry(language);
    // A cell builds only on cells of its own package (D92).
    const other = await packages.stranger(
      entry,
      uses.map((u) => u.language),
    );
    if (other !== undefined)
      return {
        outputs: [],
        ended: [],
        failed: `a ${other} cell cannot be used by a ${language} cell`,
      };
    return packages.turn(entry.id, async () => {
      const ran = await this.#run(
        await packages.start(entry),
        parts,
        uses.map((u) => u.parts),
      );
      if (ran.spent) packages.drop(entry.id);
      return ran;
    });
  }

  /** One playground's run: the documents it builds on, then its own, as its manifest composes them. */
  async #run(
    pkg: PackageClient,
    parts: ElementParts,
    uses: readonly ElementParts[],
    inSession?: InSession,
  ): Promise<Ran> {
    const { manifest } = pkg;
    for (const file of parts.files ?? [])
      if (!isFilePath(file.name))
        throw new PageError(
          `a file beside the code is named ${JSON.stringify(file.name)}, no relative path`,
        );
    const takes = workerFeatures(pkg.initialized).includes("files");
    if (parts.files && !takes)
      throw new PageError(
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
    if (!inSession) return outputsOf(pkg, document, this.#timeoutMs, parts, plain);
    // What ran in the session is not sent again (D145): the run's text is the rest.
    const { session, left, ran, only } = inSession;
    const rest = ran ? composeChain([...left, parts], manifest) : undefined;
    const kept = rest
      ? sent(rest.firstLine, [{ name: "run", text: rest.text, role: "document" }, ...files])
      : plain;
    return outputsOf(pkg, document, this.#timeoutMs, parts, plain, {
      sent: { ...kept, session },
      only,
    });
  }

  async close(): Promise<void> {
    await this.#packages.close();
  }
}
