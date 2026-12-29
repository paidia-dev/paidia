/**
 * A page's playgrounds run at build time (docs/plan.md D41, D195): the steps `outputs` and `runs` of
 * `paidia pages` (`pages.ts`), in one pass. The second runs every playground and holds it to what
 * the page says of it (`runs.ts`). The first writes: for each `<paidia-playground precompute>` of a
 * page it runs the code once with the package's own workers, and writes the outputs into the element as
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
 * editor composes it, and each `<template data-file="<path>">` a file beside the code (D96, D152), one that another
 * playground makes with its text from there (D262). The
 * workers are told both with the document, as on a page (D179). An element with a file whose path is
 * not relative fails the build, naming the page and the playground.
 *
 * Its `<template data-tests>` goes with every run as its `tests`, as the page sends
 * it: no part of the document or of its hash, and nothing a playground that builds on it gets.
 *
 * Its `argv` and `<template data-stdin>` go to the outputs that take them, and its `<template data-args>` to those
 * that it names, as the page's Run sends them (D91, D152, D264). What an output of the package does not take of it
 * fails the build. `page.ts` reads the page.
 *
 * Its `variant` says which of the package's variants run it, here as on the page (D160). One that leaves none fails
 * the build, and one whose variants do not start under Node.js is left without outputs: none of another variant is written.
 *
 * The playgrounds of a page that name one `session` (D98) run in one environment, in document
 * order (`precompute-session.ts`, D176).
 *
 * Outputs that run on Run or on change are written, and one on demand that the playground's `tabs` name and
 * that needs no selection of the reader's. An output that fails, or one of whose
 * steps takes longer than the limit, is left out (and its workers started
 * again for the next).
 */
import type { PackageClient, Produced } from "../conformance/index.ts";
import { type ChainDocument, composeChain, contextFor } from "../data/chain.ts";
import type { StatesFile, StatesSource } from "../data/states.ts";
import type { ItemsHtmlOptions } from "../data/items-html.ts";
import { argsFault } from "../data/page-args.ts";
import { documentHash, madeOf } from "../data/prefix.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { type DeclaredOutputs, outputCopies } from "../data/static-outputs.ts";
import {
  applyItems,
  isFilePath,
  type Manifest,
  pageSettings,
  pathClash,
  keepsSession,
  PlaygroundError,
  type ProduceParams,
  wrongSettings,
} from "../protocol/index.ts";
import { templateJson } from "../static/template-json.ts";
import type { Span } from "./html.ts";
import { type FileMaker, withFiles } from "./linked-files.ts";
import { held, type Hears, hearing, inOrder, PageError, Packages } from "./packages.ts";
import {
  chainsOf,
  type ElementParts,
  type PagePlayground,
  playgroundsOf,
  quoted,
  solvedOf,
  type Used,
} from "./page.ts";
import {
  type InSession,
  pageSessions,
  sessionOf,
  type SessionCell,
  type SessionRuns,
  Sessions,
} from "./precompute-session.ts";
import { statesOf, steps, type StatesRun } from "./states.ts";
import {
  type Ended,
  errorOf,
  producedFor,
  traceOf,
  type Want,
  wrongWith,
  wrongWithSolution,
} from "./runs.ts";

/** What running a playground gave. */
export interface Ran {
  /** The outputs that show something, as a page holds them. */
  outputs: readonly OutputSnapshot[];
  /** Every output that ran, in the package's order. */
  ended: readonly Ended[];
  /** Why it did not run; in a session, why the session ended with it. */
  failed?: string;
  /** The end of what the output that failed shows, where nothing says its line. */
  trace?: string;
  /** `failed` was said, with what it means for the session. */
  told?: true;
  /** What `want.states` gave (D199). */
  states?: StatesRun;
  /** A limit passed: the workers are not to be used again. */
  spent?: true;
}

/** What `runPage` runs playgrounds with: a `Precomputer`, or a test's stand-in. */
export interface PageRunner {
  /** Runs a playground that names no session: its parts, after what it builds on. */
  run(language: string, parts: ElementParts, uses: readonly Used[], want: Want): Promise<Ran>;
  /** Runs the playgrounds that name the session `name` together. */
  session(name: string, cells: readonly SessionCell[], hears: Partial<Hears>): Promise<SessionRuns>;
  /**
   * What the package of a language declares of its outputs, with its titles in the language `lang` of
   * the page (D205); without it, a group the element shows first has a copy of each output instead
   * of its own (D174).
   */
  declared?(language: string, lang: string): Promise<DeclaredOutputs | undefined>;
  /** The manifest of a language's package; without it a file that is another playground's output keeps the page's own text (D262). */
  manifest?(language: string): Promise<Manifest | undefined>;
  /**
   * The states of a proof (D199): its package's workers check the playground's document a step at a
   * time, and the outputs that follow the cursor are produced at each. `fails`: the proof is meant
   * to fail. Without it, no states are written.
   */
  states?(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
    fails: boolean,
  ): Promise<StatesRun>;
}

/** What `runPage` does, and how it writes. */
export interface PageRunOptions extends ItemsHtmlOptions {
  /** Write the outputs of the playgrounds marked `precompute` (default true). */
  write?: boolean;
  /** Run every playground, and say of each that does not go as its page says. */
  check?: boolean;
  /**
   * Write the states of the proofs (D199): `"marked"` of the playgrounds marked `states`, `"all"` of
   * every one whose package steps. Needs `stateUrl`; none by default.
   */
  states?: "marked" | "all";
  /** Where the file of states goes: its address, relative to the page, once the build keeps the file. */
  stateUrl?: (file: StatesFile) => string;
}

/** What is said of a `data-build` that holds something else than its words. */
export const unknownWord = (name: string, word: string): string =>
  `${name}: data-build holds the words \`fails\`, \`untested\` and \`states\`, not ${quoted(word)}`;

/**
 * Runs the playgrounds of a page by `runner`, each once, and gives the page.
 *
 * With `write`, each `<paidia-playground precompute>` gets its outputs: the element's setup, prelude
 * and code, which the language's manifest composes into a document, after the documents of the
 * elements of the page that its `depends-on` names (in dependency order, each once; D92). Elements
 * that have outputs already, or for which the run gives none, stay as they are. So does one that
 * names no language, or whose dependencies cannot be ordered (a cycle, an id no element has), and
 * `hears` is told why. The options are for the copies (`itemsToHtml`): without `imageUrl`, an image
 * of pixels is its `alt` there.
 *
 * With `check`, every playground runs but the `untested` ones, and `hears` is told of each whose run
 * is not what the page says (`runs.ts`, D195): what cannot run is wrong then too. The words for the
 * build are taken out of the page.
 *
 * The elements that name one `session` run together, by `runner.session`.
 *
 * A file that another playground makes has its text from there (`linked-files.ts`), for which that one runs.
 */
export async function runPage(
  html: string,
  runner: PageRunner,
  hears: Partial<Hears> = {},
  { write = true, check = false, states, stateUrl, ...options }: PageRunOptions = {},
): Promise<string> {
  const page = playgroundsOf(html);
  const chainOf = chainsOf(page);
  const wants = new Map<PagePlayground, Want>();
  for (const playground of page) {
    const { build, name, parts, template } = playground;
    if (build.untested) {
      if (check) hears.untested?.(name);
      continue;
    }
    const writes = write && playground.flag("precompute") && template("outputs") === undefined;
    if ((check || states !== undefined) && build.unknown !== undefined)
      hears.fail?.(unknownWord(name, build.unknown));
    const args = template("args");
    if (check && args && !parts.args)
      hears.fail?.(`${name}: <template data-args> ${argsFault(args.text)}`);
    // A page may leave the code, and the language, to its script.
    const empty = parts.code.trim() === "" && !build.solution;
    if (check && empty) hears.leave?.(name, "the page holds no code for it");
    const checks = check && !empty;
    if (writes || checks)
      wants.set(playground, {
        write: writes,
        check: checks,
        tabs: playground.attributes.get("tabs"),
      });
  }
  // What shows a file of a playground that runs is run in its session too.
  for (const playground of [...wants.keys()]) {
    const chain = chainOf(playground);
    for (const { name, output } of playground.parts.files ?? []) {
      const source = output && "makers" in chain ? chain.makers.get(name) : undefined;
      if (source && sessionOf(source) !== undefined && !wants.has(source)) wants.set(source, {});
    }
  }
  const runAlone: FileMaker["run"] = async (source, parts, uses, output) => {
    const { language = "" } = source;
    const want = wants.get(source) ?? {};
    const manifest = await runner.manifest?.(language);
    // The same run as its own, where that one produces it.
    const produces = manifest && producedFor(manifest, want).some((p) => p.output.id === output);
    return runner.run(language, parts, uses, produces ? want : { write: true, tabs: output });
  };
  const files = {
    chainOf,
    manifest: async (language: string) => runner.manifest?.(language),
    holds: (source: PagePlayground) =>
      source.template("outputs") !== undefined || wants.get(source)?.write === true,
  };
  // Asked for all at once: each package runs in the page's order, and packages side by side.
  // What is said of the sessions comes first.
  const inSessions = pageSessions(page, wants, chainOf, runner, hears, (playground) =>
    withFiles(playground, {
      ...files,
      run(source, ...asked) {
        if (sessionOf(source) === undefined) return runAlone(source, ...asked);
        throw new PageError(
          `a file is what ${source.name} shows, and both run in a session, which the build cannot do: mark this one \`untested\``,
        );
      },
    }),
  );
  const withTheirs = (playground: PagePlayground, solved = false) =>
    withFiles(
      playground,
      {
        ...files,
        async run(source, ...asked) {
          const together = (await inSessions).get(source);
          return together === "alone" ? runAlone(source, ...asked) : together;
        },
      },
      solved,
    );
  const later = held(hears);
  const alone = inOrder(page, later, async (playground, own) => {
    const want = wants.get(playground);
    if (!want) return undefined;
    const together = (await inSessions).get(playground);
    // Its session ended before it, which was said.
    if (together === undefined) return undefined;
    if (together !== "alone") {
      await judge(playground, together, own);
      return together.outputs;
    }
    const { name } = playground;
    const chain = chainOf(playground);
    if ("failure" in chain) {
      const why = `${name}: ${chain.failure}`;
      if (want.check) own.fail(why);
      else own.warn(why);
      return undefined;
    }
    // Held to its page, what it builds on is solved, as a reader solved it who comes this far.
    const given = async (solved: boolean) => ({
      parts: await withTheirs(playground, solved),
      uses: solved ? solvedOf(chain) : chain.uses,
    });
    const solved = want.check ? await hearing(name, own, () => given(true)) : undefined;
    // Nothing is written where a file cannot be made: a reader's Run says why (D262).
    const asIs = want.write
      ? await hearing(name, { ...own, fail: own.warn }, () => given(false))
      : undefined;
    const both = JSON.stringify(solved) === JSON.stringify(asIs);
    const once = (of: typeof asIs, what: Want) =>
      of && hearing(name, own, () => runner.run(chain.language, of.parts, of.uses, what));
    const [ran, checked] = await Promise.all([
      once(asIs, both ? want : { ...want, check: false }),
      both ? undefined : once(solved, { check: true }),
    ]);
    await judge(playground, checked ?? ran, own);
    return ran?.outputs;
  });

  /**
   * The states of the proofs (D199), written as a template that names their file. A playground in a
   * session, one whose package does not step (said only where its fence asked) and one that has
   * states already are left as they are.
   */
  async function statesPass(): Promise<Map<PagePlayground, string>> {
    const written = new Map<PagePlayground, string>();
    const asked = page.filter(
      (p) => !p.build.untested && states !== undefined && (states === "all" || p.build.states),
    );
    if (asked.length === 0) return written;
    await inOrder(asked, later, async (playground, own) => {
      const { name, parts, build, attributes, template } = playground;
      if (template("states") !== undefined || parts.code.trim() === "") return;
      const chain = chainOf(playground);
      if ("failure" in chain) {
        if (build.states) own.fail(`${name}: states: ${chain.failure}`);
        return;
      }
      const { language } = chain;
      if (attributes.has("session")) {
        if (build.states) own.fail(`${name}: states: a playground in a session has none`);
        return;
      }
      const ask = runner.states?.bind(runner);
      if (!ask) return;
      const ran = await hearing(name, own, async () =>
        ask(language, await withTheirs(playground), chain.uses, build.fails),
      );
      if (!ran) return;
      if (ran.unsupported) {
        if (build.states)
          own.fail(`${name}: states: the workers of ${language} do not check in steps`);
        return;
      }
      if (ran.failed !== undefined) own.fail(`${name}: states: ${ran.failed}`);
      if (!ran.file || !stateUrl) return;
      const source: StatesSource = {
        states: 1,
        src: stateUrl(ran.file),
        documentHash: ran.file.documentHash,
      };
      written.set(playground, `<template data-states>${templateJson(source)}</template>`);
      own.stated(name);
    });
    return written;
  }

  /** Says what of a run did not end, and with `check` what is wrong with it. */
  async function judge(playground: PagePlayground, ran: Ran | undefined, own: Hears) {
    const { name, language, parts, build, attributes } = playground;
    const say = (why: string | undefined) => {
      if (why === undefined) return;
      if (check) own.fail(`${name}: ${why}`);
      else own.warn(`${name}: ${why}`);
    };
    if (!ran) return;
    if (ran.failed !== undefined) return ran.told ? undefined : say(ran.failed);
    for (const { run, why } of ran.ended)
      if (why !== undefined && !(check && run)) own.warn(`${name}: ${why}`);
    if (!wants.get(playground)?.check) return;
    if (!ran.ended.some((e) => e.run))
      return own.leave(name, `Run of ${language} produces nothing without a place in the code`);
    own.ran(name);
    const { fails, expected, solution } = build;
    const tabs = attributes.get("tabs");
    if (parts.code.trim() !== "")
      say(wrongWith(ran.ended, { fails, tabs, expected: solution ? undefined : expected }));
    const chain = chainOf(playground);
    if (!solution || "failure" in chain) return;
    const solves = await hearing(name, own, async () =>
      runner.run(
        chain.language,
        { ...(await withTheirs(playground, true)), code: solution },
        solvedOf(chain),
        { check: true, tests: parts.tests !== undefined },
      ),
    );
    if (solves) say(solves.failed ?? wrongWithSolution(solves.ended, { expected, tabs }));
  }

  const [results] = await Promise.all([alone, inSessions]);
  const stated = await statesPass();
  later.say();
  const edits: (Span & { text: string })[] = [];
  for (const [i, playground] of page.entries()) {
    const { to, slots, language, lang, attributes, build } = playground;
    if (check) for (const place of build.places) edits.push({ ...place, text: "" });
    const statesTemplate = stated.get(playground);
    if (statesTemplate !== undefined) edits.push({ from: to, to, text: statesTemplate });
    const outputs = results[i];
    if (!wants.get(playground)?.write || !outputs || outputs.length === 0) continue;
    // With `chrome="none"` the playground is the editor alone: the outputs are there for the page's
    // own `<paidia-output>`, and nothing is drawn beside the code (D230).
    const copies =
      attributes.get("chrome") === "none"
        ? ""
        : outputCopies(outputs, {
            ...options,
            declared: language === undefined ? undefined : await runner.declared?.(language, lang),
            tabs: attributes.get("tabs"),
            has: (name) => slots.has(`output-${name}`),
          });
    const template = `<template data-outputs>${templateJson(outputs)}</template>`;
    edits.push({ from: to, to, text: template + copies });
  }
  let out = "";
  let at = 0;
  for (const { from, to, text } of edits) {
    out += html.slice(at, from) + text;
    at = to;
  }
  return out + html.slice(at);
}

let documents = 0;

/** What a run sends beside the document it names. */
type Sent = Pick<ProduceParams, "tests">;

/** A playground's place in a session: its name, and the text to run where parts of it ran there before. */
interface Kept {
  readonly session: string;
  readonly own?: { readonly text: string; readonly firstLine: number };
  readonly only: boolean;
  readonly fails: boolean;
}

/** What a message calls an error. */
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The outputs of `document` that `want` takes, produced in `pkg`, told with `files`, up to one that
 * passes the limit (the workers are then spent). The input goes to the outputs that take it. An
 * output that keeps a session runs with `kept` where the playground is in one, alone with `only`.
 */
async function outputsOf(
  pkg: PackageClient,
  document: ChainDocument,
  timeoutMs: number,
  { stdin, argv, args, files }: Pick<ElementParts, "argv" | "stdin" | "args" | "files">,
  sent: Sent,
  want: Want,
  kept?: Kept,
): Promise<Ran> {
  const { manifest } = pkg;
  const uri = pkg.open(document.text, {
    uri: `playground:///precompute/${++documents}${manifest.extensions[0] ?? ""}`,
    context: contextFor(document, files),
  });
  const documentIs = documentHash(document.text, madeOf(files));
  const outputs: OutputSnapshot[] = [];
  const ended: Ended[] = [];
  let failed: string | undefined;
  let trace: string | undefined;
  let spent = false;
  for (const { output, trigger, run, judges, written } of producedFor(manifest, want)) {
    const inSession = kept !== undefined && trigger === "run" && keepsSession(output);
    if (kept?.only && !inSession) continue;
    const takes = output.takes ?? [];
    const given = {
      ...sent,
      ...(inSession ? { session: kept.session } : {}),
      ...(stdin !== undefined && takes.includes("stdin") ? { stdin } : {}),
      ...(argv !== undefined && takes.includes("argv") ? { argv } : {}),
      ...pageSettings(output, args?.[output.id]),
    };
    const own = inSession ? kept.own : undefined;
    // Also when it is 0: without it, the page counts the lines of what a playground builds on,
    // which a run in a session was not sent.
    const { firstLine } = own ?? document;
    const as = { output: output.id, run, judges, firstLine };
    let done: Produced;
    try {
      done = await pkg.produce(
        { output: output.id, textDocument: { uri, ...own }, trigger, ...given },
        { timeoutMs },
      );
    } catch (error) {
      const why = `${output.id}: ${messageOf(error)}`;
      ended.push({ ...as, why, items: [] });
      spent = error instanceof PlaygroundError && error.code === "timeout";
      if (inSession || (kept && spent)) failed ??= why;
      if (spent) break;
      continue;
    }
    const { status } = done;
    const items = applyItems([], done.items);
    const one = { ...as, status, items };
    ended.push(one);
    if (inSession && status === "error" && !kept.fails && failed === undefined) {
      failed = errorOf(one);
      trace = traceOf(one);
    }
    if (items.length > 0 && written)
      outputs.push({
        snapshot: 1,
        output: output.id,
        language: manifest.id,
        items,
        status,
        firstLine,
        documentHash: documentIs,
      });
  }
  if (!spent) pkg.notify("textDocument/didClose", { textDocument: { uri } });
  return {
    outputs,
    ended,
    ...(failed === undefined ? {} : { failed }),
    ...(trace === undefined ? {} : { trace }),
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
      run: (pkg, parts, uses, want, inSession) => this.#run(pkg, parts, uses, want, inSession),
    });
  }

  /** The outputs of a playground's parts in `language` that show something. */
  async compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[] = [],
  ): Promise<readonly OutputSnapshot[]> {
    return (await this.run(language, parts, uses, { write: true })).outputs;
  }

  /**
   * Runs a playground's parts in `language`, composed as its manifest says: once, however often the
   * site has them. Rejects with `NoWorkers` where no workers run them here, and with a `PageError`
   * for a playground that cannot run as it is written.
   */
  run(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
    { write = false, check = false, tests = false, tabs, states }: Want,
  ): Promise<Ran> {
    const key = `${language}\0${JSON.stringify([parts, uses, write, check, tests, tabs, states])}`;
    let done = this.#done.get(key);
    if (!done) {
      done = this.#alone(language, parts, uses, {
        write,
        check,
        tests,
        tabs,
        ...(states ? { states } : {}),
      });
      this.#done.set(key, done);
    }
    return done;
  }

  /**
   * Runs the playgrounds of one page that name the session `name`, in document order, in one
   * environment, as a reader who presses Run on each in turn runs them (D176). One that nobody
   * wants, or that comes after one that failed, has no run; `hears` is told of a failure, and of a
   * package that keeps no session, whose playgrounds are to run alone.
   */
  session(
    name: string,
    cells: readonly SessionCell[],
    hears: Partial<Hears> = {},
  ): Promise<SessionRuns> {
    return this.#sessions.compute(name, cells, hears);
  }

  /** The states of a playground's proof, as `PageRunner.states` says; run once however often the site has it. */
  async states(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
    fails: boolean,
  ): Promise<StatesRun> {
    return (await this.run(language, parts, uses, { states: { fails } })).states ?? {};
  }

  /** What `PageRunner.manifest` says. */
  manifest(language: string): Promise<Manifest | undefined> {
    return this.#packages.manifestOf(language);
  }

  /** What `PageRunner.declared` says: read, the package's workers stay as they are. */
  async declared(language: string, lang: string): Promise<DeclaredOutputs | undefined> {
    const entry = await this.#packages.find(language);
    return entry && (await this.#packages.titled(entry, lang));
  }

  async #alone(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
    want: Want,
  ): Promise<Ran> {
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
        failed: `a ${quoted(other)} cell cannot be used by a ${language} cell`,
      };
    return packages.turn(entry.id, async () => {
      const ran = await this.#run(
        await packages.start(entry, parts.variant),
        parts,
        uses.map((u) => u.parts),
        want,
      );
      if (ran.spent) packages.drop(entry.id, parts.variant);
      return ran;
    });
  }

  /** One playground's run: the documents it builds on, then its own, as its manifest composes them. */
  async #run(
    pkg: PackageClient,
    parts: ElementParts,
    uses: readonly ElementParts[],
    want: Want,
    inSession?: InSession,
  ): Promise<Ran> {
    const { manifest } = pkg;
    for (const file of parts.files ?? [])
      if (!isFilePath(file.name))
        throw new PageError(
          `a file beside the code is named ${JSON.stringify(file.name)}, no relative path of a file`,
        );
    const clash = pathClash((parts.files ?? []).map(({ name }) => name));
    if (clash) throw new PageError(`of the files beside the code, ${clash}`);
    for (const [id, given] of Object.entries(parts.args ?? {})) {
      const output = manifest.outputs.find((one) => one.id === id);
      const wrong = output
        ? wrongSettings(output, given)
        : `the package ${manifest.id} has no output ${quoted(id)}`;
      if (wrong !== undefined) throw new PageError(`of its data-args, ${wrong}`);
    }
    // The tests, as the element sends them, whatever the output is.
    const sent: Sent = parts.tests ? { tests: parts.tests } : {};
    const document = composeChain([...uses, parts], manifest);
    if (want.states && !inSession) {
      if (!steps(manifest)) return { outputs: [], ended: [], states: { unsupported: true } };
      const states = await statesOf(pkg, document, this.#timeoutMs, parts, sent, want.states.fails);
      return { outputs: [], ended: [], states, ...(states.spent ? { spent: true as const } : {}) };
    }
    if (!inSession) return outputsOf(pkg, document, this.#timeoutMs, parts, sent, want);
    // What ran in the session is not sent again (D145): the run's text is the rest.
    const { session, left, ran, only, fails } = inSession;
    const rest = ran ? composeChain([...left, parts], manifest) : undefined;
    return outputsOf(pkg, document, this.#timeoutMs, parts, sent, want, {
      session,
      ...(rest ? { own: { text: rest.text, firstLine: rest.firstLine } } : {}),
      only,
      fails,
    });
  }

  async close(): Promise<void> {
    await this.#packages.close();
  }
}
