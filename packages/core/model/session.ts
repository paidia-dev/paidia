/**
 * The model's engine (docs/plan.md D111, D113, D137): the kernel's connection, its placement by
 * the code's provenance (D105), the wait for a ready engine as named steps with deadlines, and
 * the language server: whether it is wanted, its `initialize`, and the document a worker hears
 * of when no editor session holds it.
 */

import type { PreloadStage } from "../../data/preload.ts";
import {
  type By,
  type Connection,
  type DocumentSync,
  type EngineState,
  isAutorun,
  open,
  type Prepared,
  settings,
} from "../../kernel/index.ts";
import {
  isLocaleTag,
  lacksAt,
  PAGE_KINDS,
  PlaygroundError,
  PROTOCOL_VERSION,
  type Role,
  ROLES,
  stepsIn,
  workersFor,
} from "../../protocol/index.ts";
import type { HeldDocument, LspLink } from "../lsp-session.ts";
import { askAgain, missed } from "./again.ts";
import type { RemoteNow, ServerEngine } from "./core-port.ts";
import {
  besideKeys,
  composedDocument,
  documentContext,
  makeWhy,
  trust,
  unreadFiles,
  loadStored,
} from "./document.ts";
import { editorRung, needEditor, watchReturn } from "./editor-attach.ts";
import { asError, disposedError } from "./errors.ts";
import { offeredExamples } from "../examples.ts";
import { byOf } from "../given.ts";
import type { Disposer, Slice } from "./feature.ts";
import { begin, brought, installed, loadWanted } from "./hosts.ts";
import { endRuns, holds, produceDue } from "./outputs.ts";
import type { Parts } from "./parts.ts";
import { runOutputs } from "../runs.ts";
import { featureSlice, refresh } from "./state.ts";
import type { LanguageInfo, VariantState } from "./types.ts";

/** The engine's side of a model: its connection and where that is being placed, the language server's state. */
export class SessionState {
  /** The kernel's connection to the engine (D111): admission happens inside it. */
  conn: Connection | undefined;
  /** The connection is moving to the engine the code's provenance calls for (D105). */
  placing: Promise<void> | undefined;
  packageError: PlaygroundError | undefined;
  engineError: PlaygroundError | undefined;
  /** The remote the playground names is not one of the site's (`remoteUnknown`): the name and its error, kept while the name is. */
  remoteError: { readonly name: string; readonly error: PlaygroundError } | undefined;
  offEngine: (() => void) | undefined;
  /** Stops following the page's language (`speech.ts`). */
  offLanguage: (() => void) | undefined;
  /** Where in the page the playground is shown, once it is: the page's language there counts. */
  place: Node | undefined;
  /** The language the titles were last asked for in, and how often they were asked for again. */
  spokenIn: string | undefined;
  spoken = 0;
  /** The package as it was last asked for (`loadPackage`): a new promise where a failure is asked for again. */
  ready!: Promise<void>;
  /** The first connection, however often the package was asked for; it never rejects. */
  readonly came: Promise<void>;
  #here!: () => void;
  // The language server.
  /** Whether the language server's worker is wanted (D113): once it is, always. */
  serverWanted = false;
  /** The text of this playground's own that a Run took along to the site's remote last, and its engine (`mayGo`, D249). */
  along: { readonly engine: number; readonly text: string } | undefined;
  /** `activate()` was called: the model's queries need the server. */
  activated = false;
  /** The reader turned to the editor, or the page asked the server something (D178). */
  turned = false;
  /**
   * What the language server's session says of itself, from the first ask until the connection goes.
   * A restart of the engine changes nothing here: the engine replays `initialize` and the open
   * documents, and the state shows the server `starting` until it is back (`serverNow`, `./state.ts`).
   */
  serverState: "off" | "starting" | "ready" | "failed" = "off";
  /**
   * The server failed to start, and neither a run nor `activate()` has asked for it since. While
   * it belongs on the site's remote, nothing else asks again (`asksServer`).
   */
  serverGivenUp = false;
  /** The document with no session (below the `full` rung): its version, and the text the worker last heard. */
  headless: HeldDocument | undefined;
  /**
   * The version of the document the worker last heard, from the session or the model
   * (`FeatureHost.document.told`); none before it is opened and after it is closed.
   */
  told: number | undefined;
  /** What went with that version (D179), as JSON: the files, and where the code is. */
  heard: string | undefined;
  /** The elements that name the site's remote's host (`RemoteLink.names`), registered with each connection in turn. */
  readonly named = new Set<{ element: Element; question: boolean; off: Disposer | undefined }>();
  /** The snapshot's `variant` key, from the first connection on (`variantState`). */
  variant: Slice<{ variant: VariantState | undefined }> | undefined;

  constructor() {
    this.came = new Promise((resolve) => {
      this.#here = resolve;
    });
  }

  /** There is a connection. */
  arrived(): void {
    this.#here();
  }
}

/**
 * Whether `role` needs a worker that runs on the site's remote now, or would at the next start
 * (docs/plan.md D93, D125): starting the role then sends the code there. A connection may hold
 * the language server there and run the outputs here, or the reverse.
 */
export function reachesRemote(
  { package: { manifest }, remote }: Pick<Connection, "package" | "remote">,
  role: Role,
): boolean {
  const { workers } = manifest;
  return workersFor(manifest, [role]).some((i) =>
    remote.workers.includes((workers[i] as (typeof workers)[number]).id),
  );
}

/** The limit for a step of starting the engine, which each progress report starts again. */
export const START_STEP_MS = 60_000;

/** A connection to the package's engine for this playground's document and provenance. */
async function openConnection(me: Parts, follows?: Connection): Promise<Connection> {
  const o = me.options;
  const id = me.id;
  let { spoken } = me.session;
  const conn = await open(o.language, {
    ...(o.base === undefined ? {} : { base: o.base }),
    ...(o.scope === undefined ? {} : { scope: o.scope }),
    // A remote the site does not have is the playground's error; its package still loads.
    ...(o.remote === undefined ? {} : { remote: remoteUnknown(me) ? "off" : o.remote }),
    ...(o.variant === undefined ? {} : { variant: o.variant }),
    locale: o.locale,
    trust: trust(me),
    uri: (manifest) => `playground:///${id}/main${manifest.extensions[0] ?? ""}`,
    ...(follows ? { follows } : {}),
  });
  // The language or the site's titles changed while it opened.
  while (spoken !== me.session.spoken && !me.disposed) {
    ({ spoken } = me.session);
    await conn.speak(o.locale);
  }
  return conn;
}

/**
 * Connects to the engine the code's provenance calls for: foreign code runs at the default
 * sandbox in an engine of its own whenever the page's sandbox lowers anything (D105), and
 * never meets the page's engine. `from` is the connection being left: its consents carry over.
 */
export async function connectEngine(me: Parts, from?: Connection): Promise<void> {
  // The features the page's options name are in before the first connection opens (the remote).
  // (One turn first: a facade names them right after the constructor.)
  if (!from) await Promise.resolve().then(() => installed(me));
  let conn = from ?? (await openConnection(me));
  while (!me.disposed && (conn === from || !conn.suits(trust(me)))) {
    const next = await openConnection(me, conn);
    if (conn !== from) conn.close();
    conn = next;
  }
  if (me.disposed) {
    if (conn !== from) conn.close();
    throw disposedError();
  }
  bind(me, conn);
}

/**
 * Loads the package, and once it is there what the store and the page's link hold for it. `ready`
 * is this attempt's.
 */
export function loadPackage(me: Parts): void {
  const loading = connectEngine(me).then(
    () => {},
    (error: unknown) => {
      if (me.disposed) throw disposedError();
      me.session.packageError = asError(error);
      missed(me);
      refresh(me);
      throw me.session.packageError;
    },
  );
  // A rejection nobody reads is not an unhandled one: `ready` is what reports it.
  loading.catch(() => {});
  me.session.ready = loading;
  me.document.loaded = loadStored(me).then(() => {});
}

/** Asks again for a package that did not load (`again.ts`). */
export function askPackage(me: Parts): void {
  if (!me.session.packageError) return;
  me.session.packageError = undefined;
  loadPackage(me);
  refresh(me);
}

/**
 * The remote the playground names, when the site has none by that name (D93): a name of its
 * `configure({ remotes })`, never a URL. The playground's error; its package loads without one.
 */
export function remoteUnknown(me: Parts): PlaygroundError | undefined {
  const wanted = me.options.remote;
  if (wanted === undefined || wanted === "off" || settings().remotes.includes(wanted))
    return undefined;
  if (me.session.remoteError?.name !== wanted)
    me.session.remoteError = {
      name: wanted,
      error: new PlaygroundError(
        "remote-unknown",
        `remote ${JSON.stringify(wanted)} is not one of this site's remotes: name one that configure({ remotes }) holds, or "off"`,
      ),
    };
  return me.session.remoteError.error;
}

function bind(me: Parts, conn: Connection): void {
  me.session.conn = conn;
  // The kernel forgets it too.
  if (conn.foreign) me.session.along = undefined;
  // The snapshot's `variant` (D160): a slice of its own, read again whenever the model moves.
  me.session.variant ??= featureSlice<{ variant: VariantState | undefined }>(
    me,
    { name: "variant", own: true },
    { variant: undefined },
    () => ({ variant: variantState(me) }),
  );
  // The rows that ask for the package or the engine's placement (a remote, input fields).
  void loadWanted(me);
  // The elements that name the host name it to this connection now.
  for (const entry of me.session.named) {
    entry.off?.();
    entry.off = conn.remote.names(entry.element, { question: entry.question });
  }
  for (const bind of me.hosts.hooks.bind) bind(conn);
  watchReturn(me);
  const offState = conn.onState((s) => engineChanged(me, conn, s));
  // What Run says of the package follows what came ahead of its first start (D175), and `stuck` a
  // text that the worker is given again (D208).
  const outputsSleep = () => conn.remote.resting("outputs") === "asleep";
  let slept = outputsSleep();
  const offDownload = conn.onDownload(() => {
    // What the outputs' worker remembered is gone, though the engine is as it was (D240).
    const sleeps = outputsSleep();
    if (sleeps && !slept) for (const heard of me.hosts.hooks.slept) heard();
    slept = sleeps;
    refresh(me);
  });
  // The outputs that follow the code waited for the reader (D249).
  const offFollows = conn.remote.onFollows(() => queueMicrotask(() => produceDue(me)));
  me.session.offEngine = () => {
    offState();
    offDownload();
    offFollows();
  };
  me.session.arrived();
  engineChanged(me, conn, conn.state);
}

/**
 * Registers an element that names the site's remote's host (D115), with the connection there is
 * now and each later one; the model's end takes it away.
 */
export function nameHost(me: Parts, element: Element, question: boolean): Disposer {
  const entry = {
    element,
    question,
    off: me.session.conn?.remote.names(element, { question }),
  };
  me.session.named.add(entry);
  return () => {
    entry.off?.();
    me.session.named.delete(entry);
  };
}

/** The model's end: no element names the host for it any more. */
export function unnameAll(me: Parts): void {
  for (const entry of me.session.named) entry.off?.();
  me.session.named.clear();
}

/** The site's remote and the engine now, for the feature that asks the reader: none without either. */
export function remoteNow(me: Parts): RemoteNow | undefined {
  const l = me.session.conn;
  const facts = l?.remote.facts;
  if (!l || !facts) return undefined;
  return Object.freeze({
    facts,
    workers: l.remote.workers,
    consented: l.remote.consented,
    turned: l.remote.turned,
    follows: l.remote.follows,
    agreed: l.remote.agreed,
    agreedToRun: l.remote.agreedToRun,
    declined: l.remote.declined,
    namesHost: l.remote.namesHost,
    engine: l.state,
    failure: l.failure,
    again: l.remote.again,
    // The language server on its way back is news, also beside an outputs' worker that runs.
    resting: l.remote.resting("lsp") === "waking" ? "waking" : l.remote.resting(),
    reaches: (role: Role) =>
      (role !== "outputs" || l.package.manifest.outputs.length > 0) && reachesRemote(l, role),
  });
}

/** `CorePort.mayGo`. */
export function mayGo(me: Parts, role?: Role): boolean {
  const l = me.session.conn;
  if (!l || !(role ? [role] : ROLES).some((one) => reachesRemote(l, one))) return true;
  const { along } = me.session;
  // The text of its own, not the composed one: other playgrounds ask as they compose theirs, which this one's may ask in turn.
  return l.remote.turned || (along?.engine === l.engineId && along.text === ownText(me));
}

/** `CorePort.turned`. */
export function isTurned(me: Parts): boolean {
  const l = me.session.conn;
  return !l || !reachesRemote(l, "outputs") || (l.remote.turned && l.remote.agreedToRun);
}

/** What a playground adds to the document of one that reads it, as one text to compare. */
export const ownText = ({ options, model }: Parts): string =>
  JSON.stringify([options.setup, options.prelude, model.code]);

/** Moves the code to the engine its provenance calls for, when that changed. The runs of the old one end. */
export function placeEngine(me: Parts): void {
  const current = me.session.conn;
  if (!current || me.disposed || me.session.placing || current.suits(trust(me))) return;
  // While the connection is open: what a feature kept in that engine is released there.
  for (const leave of me.hosts.hooks.leave) leave();
  me.session.offEngine?.call(me.model);
  me.session.offEngine = undefined;
  endRuns(me, undefined, true, true);
  dropConnection(me);
  current.close();
  const placing = connectEngine(me, current).catch(() => {});
  me.session.placing = placing;
  void placing.then(() => {
    if (me.session.placing === placing) me.session.placing = undefined;
    // The provenance moved again while the connection opened.
    placeEngine(me);
  });
}

/** The connection, once no move to another engine is under way. */
export async function placed(me: Parts): Promise<Connection> {
  while (me.session.placing) await me.session.placing;
  return me.session.conn as Connection;
}

/** The engine's connection is gone: a new activation makes a new one. */
function dropConnection(me: Parts): void {
  me.session.headless = undefined;
  me.session.told = undefined;
  me.session.heard = undefined;
  sessionIs(me, "off");
  me.hosts.server?.dropped();
}

function engineChanged(me: Parts, conn: Connection, s: EngineState): void {
  if (me.disposed) return;
  if (s.kind === "restarting")
    me.session.engineError = new PlaygroundError("engine-restarted", s.reason);
  if (s.kind === "failed") me.session.engineError = asError(conn.failure ?? new Error(s.reason));
  // Ready without a worker that the remote refused (D125): that is the error, until it runs.
  if (s.kind === "ready" && conn.failure !== undefined)
    me.session.engineError = asError(conn.failure);
  else if (s.kind === "ready" && me.session.engineError?.code.startsWith("remote-")) {
    me.session.engineError = undefined;
    // The server that this playground gave up runs: to ask for it costs the remote nothing.
    me.session.serverGivenUp = false;
  }
  // What failed works again: a restart or a start after a failure (D147). A language server that
  // failed to start keeps its error until it starts.
  else if (s.kind === "ready" && me.session.serverState !== "failed")
    me.session.engineError = undefined;
  if (s.kind === "idle") {
    me.session.engineError = undefined;
    // The engine stopped: the connection is gone, a new activation makes a new one.
    dropConnection(me);
  }
  if (s.kind === "ready") {
    void connect(me, conn).catch(() => {});
    queueMicrotask(() => produceDue(me));
  }
  refresh(me);
}

/** What the language server's session says of itself now. */
export function sessionIs(me: Parts, state: SessionState["serverState"]): void {
  me.session.serverState = state;
  if (state === "failed") me.session.serverGivenUp = true;
}

/** A run or `activate()`: a language server that failed to start is asked for once more (D125). */
export function askServerAgain(me: Parts): void {
  me.session.serverGivenUp = false;
}

/**
 * Whether the session asks for the language server now: it is wanted, and the site's remote did not
 * refuse it since a run or `activate()` last asked. A remote counts each ask (D71, D125), so an
 * editor being made, a live output or an engine that is back does not ask it again; a server that
 * runs here costs nobody anything, and each of them does.
 */
export function asksServer(me: Parts): boolean {
  const l = me.session.conn;
  return wantsServer(me) && !(me.session.serverGivenUp && l && reachesRemote(l, "lsp"));
}

/**
 * The variant the engine runs, once it is ready (D160): its index, where the code a run evaluates
 * goes, what it lacks in the package's words, and each better one passed over with why. The
 * runtime and the first variant's fallback stay `state.runtime` and `state.fallback`.
 */
export function variantState(me: Parts): VariantState | undefined {
  const l = me.session.conn;
  const engine = me.disposed ? undefined : l?.state;
  if (!l || engine?.kind !== "ready") return undefined;
  const where = reachesRemote(l, "outputs") ? "remote" : "browser";
  return {
    index: engine.variant,
    where,
    lacks: where === "remote" ? [] : lacksAt(l.package.manifest, engine.variant),
    skipped: engine.skipped ?? [],
  };
}

export function language(me: Parts): LanguageInfo | undefined {
  const conn = me.session.conn;
  if (!conn) return undefined;
  const { manifest } = conn.package;
  return {
    id: manifest.id,
    name: manifest.name,
    aliases: manifest.aliases ?? [],
    outputs: manifest.outputs,
    groups: manifest.groups ?? [],
    examples: offeredExamples(manifest).map((example) => example.name),
    download: conn.package.downloadOf(roles(me)).bytes,
    license: manifest.license,
    foreign: conn.packageProvenance === "foreign",
    steps: stepsIn(manifest),
  };
}

/**
 * The engine, ready: started through the connection for `role` (a run is admitted there,
 * D105), each step timed by `limit`. A run toward the site's remote starts through its own
 * connection also on an engine another playground started, before its document is told: the
 * kernel weighs what it sends there by this run's reason (D123).
 */
export async function engineReady(
  me: Parts,
  limit: number,
  signal: AbortSignal,
  role: "run" | "action" | "lsp",
  by: By | "auto",
): Promise<Connection> {
  await me.session.ready;
  const l = await placed(me);
  // Nothing is sent to a remote before the reader agrees and turns to the playground (D249), and an unknown remote is an error (D93).
  await installed(me);
  const unknown = remoteUnknown(me);
  if (unknown) throw unknown;
  if (reachesRemote(l, "outputs") && !l.remote.facts)
    throw new PlaygroundError(
      "no-variant",
      `no variant of ${l.package.manifest.name} runs here, and the site names no remote to take its workers`,
    );
  // Without the feature that asks the reader, nothing is sent to a remote.
  if (reachesRemote(l, "outputs") && !me.hosts.remote)
    throw new PlaygroundError(
      "remote-consent",
      `${l.package.manifest.name} runs on the site's remote, and this model has no \`remote\` feature to ask the reader`,
    );
  // An autorun's own text needs no agreement, and the kernel judges that it is its own (D123).
  if (reachesRemote(l, "outputs") && !isAutorun(by) && !l.remote.consented)
    throw new PlaygroundError(
      "remote-consent",
      `running ${l.package.manifest.name} sends the code to ${l.remote.facts?.host ?? "the site's remote"}: ${
        l.remote.agreed && !l.remote.declined
          ? "the reader has not turned to this playground yet, by a press of Run or in its editor"
          : "the reader has to agree first, with a press on a control that names the host"
      }`,
    );
  const engine = l;
  const stepName = (s: EngineState): string =>
    s.kind === "loading"
      ? `downloading ${l.package.manifest.name}`
      : s.kind === "restarting"
        ? "restarting the engine"
        : "starting the engine";
  await new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (fn: () => void) => {
      clearTimeout(timer);
      off();
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    const arm = (step: string) => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          done(() =>
            reject(
              new PlaygroundError("timeout", `${step} took longer than ${limit} ms`, {
                step,
                ms: limit,
              }),
            ),
          ),
        limit,
      );
    };
    const onAbort = () => done(() => reject(new DOMException("cancelled", "AbortError")));
    const off = engine.onState((s) => {
      if (s.kind === "ready") done(resolve);
      else if (s.kind === "failed")
        done(() => reject(asError(engine.failure ?? new Error(s.reason))));
      else arm(stepName(s));
    });
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) return onAbort();
    const s = engine.state;
    const ownStart = role === "run" && reachesRemote(l, "outputs");
    // An autorun's text goes there with the page's files, which its start names (D123, D179).
    const beside = isAutorun(by) ? besideKeys(me) : undefined;
    if (s.kind === "ready" && !ownStart) return done(resolve);
    if (s.kind !== "ready") arm(stepName(s));
    if (s.kind === "idle" || s.kind === "failed" || ownStart)
      engine.start(role, makeWhy(me, by, beside), { roles: startRoles(me, l) }).then(
        () => {
          if (engine.state.kind === "ready") done(resolve);
        },
        (error: unknown) => done(() => reject(asError(error))),
      );
  });
  return l;
}

/**
 * Whether the language server starts by itself, after Run's worker (D178): it runs here in a worker
 * that runs no outputs, and there is something to run. Else a press starts all the package has.
 */
export function startsApart(l: Connection): boolean {
  const { manifest } = l.package;
  const run = workersFor(manifest, ["outputs"]);
  return (
    !reachesRemote(l, "lsp") &&
    workersFor(manifest, ["lsp"]).some((i) => !run.includes(i)) &&
    runOutputs(manifest.outputs).length > 0
  );
}

/**
 * Whether the language server's worker is wanted (D113, D114, D178): at the `full` rung, once the
 * reader turned to the editor or `activate()` was called (the model's queries need it), or, for a
 * server that does not start apart, once an element is attached; from then on always. A model with
 * none of these runs on the `outputs` worker alone, and the host's `initialize` and the document go
 * to it (`initialized`, `syncHeadless`).
 */
function wantsServer(me: Parts): boolean {
  const { session, attach } = me;
  const l = session.conn;
  session.serverWanted ||=
    editorRung(me) === "full" &&
    (session.activated ||
      session.turned ||
      ((attach.host ?? attach.editor) !== undefined && l !== undefined && !startsApart(l)));
  return session.serverWanted;
}

/**
 * The roles whose workers a press of Run brings, which its label counts: Run's, and the language
 * server's when it is wanted, also when that starts right after (D178).
 */
function roles(me: Parts): Role[] {
  const l = me.session.conn;
  return wantsServer(me) && !(l && serverWaits(me, l)) ? ["outputs", "lsp"] : ["outputs"];
}

/**
 * The roles the engine starts with. A language server that starts apart comes after (D178), and one
 * on the site's remote starts with its session and nothing else: one place asks the remote for it,
 * and a refusal ends no start of Run's worker (D125).
 */
function startRoles(me: Parts, l: Connection): Role[] {
  return reachesRemote(l, "lsp") || startsApart(l) ? ["outputs"] : roles(me);
}

/**
 * Makes the playground ready ahead of the reader (D175): what a press of Run would start
 * (`startRoles`), and no more. The rules of when it may are the kernel's (`Connection.preload`),
 * which is told whether the playground is still in the page.
 */
export async function preload(me: Parts, stage: PreloadStage): Promise<Prepared> {
  try {
    await me.session.ready;
    // A share link or a stored program may be someone else's: it goes to an engine of its own.
    await me.document.loaded;
    const l = await placed(me);
    if (me.disposed) return { ready: false };
    const element = me.options.element as Partial<Element> | undefined;
    const there = () => !me.disposed && element?.isConnected !== false;
    return await l.preload(stage, startRoles(me, l), there);
  } catch {
    return { ready: false };
  }
}

/**
 * The language server's worker is on the site's remote and its start waits (D125): no feature
 * asks the reader, or a feature holds it back (the `remote` feature, until they agree and turn to this playground; a
 * start's question with `check` that no press asked). Nothing they type goes there, so
 * the server starts with the press that agrees, and until then the editor has none (no
 * diagnostics), while the other roles run.
 */
function serverWaits(me: Parts, l: Connection): boolean {
  return reachesRemote(l, "lsp") && (!me.hosts.remote || holds(me, l, "auto", "auto", "lsp"));
}

/** Whether this playground has a language server: the `full` rung, and a worker that serves `lsp`. */
export function hasLanguageServer(me: Parts, l: Connection): boolean {
  return (
    editorRung(me) === "full" &&
    l.package.manifest.workers.some((w) => w.serves.includes("lsp")) &&
    !serverWaits(me, l)
  );
}

/** Loads the `lsp` feature if the language server is wanted and the model has its row. */
async function loadServer(me: Parts, l: Connection): Promise<void> {
  if (!hasLanguageServer(me, l) || !wantsServer(me)) return;
  if (startsApart(l)) {
    // A stranger's text that the reader has not run brings no server, which is no failure (D115).
    l.admission.check(makeWhy(me, "auto", besideKeys(me)));
    // The kernel holds an `initialize` that comes while a worker joins: a run's comes first (D178).
    await initialized(me, l);
  }
  const { features, missed: gone, rows } = me.hosts;
  if (!features.has("lsp") && !gone.has("lsp") && rows.has("lsp")) await brought(me, "lsp");
}

/**
 * The engine is ready: loads the `lsp` feature if it is wanted and the rows that ask for the
 * placement, then the features that follow the engine connect (the session, D113). It waits for the
 * session (`forServer`), but not for that of a server that starts apart, which holds up no run (D178).
 */
export async function connect(
  me: Parts,
  l: Connection,
  forServer = !startsApart(l),
): Promise<void> {
  const loaded = loadServer(me, l);
  if (forServer) await loaded;
  else loaded.catch(() => {});
  await loadWanted(me);
  const server = loaded.then(() => {
    // The playground may have left this engine, or the engine have stopped, meanwhile.
    if (me.session.conn === l && l.state.kind === "ready")
      return me.hosts.server?.connect(serverEngine(me, l));
    return undefined;
  });
  if (!forServer) server.catch(() => {});
  await Promise.all([
    ...[...me.hosts.hooks.ready].map(async (ready) => {
      await ready();
    }),
    forServer ? server : undefined,
  ]);
}

/**
 * The reader turned to the editor, or the page asks the language server something (D178): a server
 * that starts apart is wanted from now on. Resolves once it is there, or did not come; while the
 * engine does not run, nothing starts, and the next Run brings it.
 */
export async function turn(me: Parts): Promise<void> {
  me.session.turned = true;
  // Run's label names what a press brings now.
  refresh(me);
  const l = me.session.conn;
  if (l?.state.kind === "ready") await connect(me, l, true).catch(() => {});
}

/**
 * The engine's language-server side for this playground (`CorePort.server`, D85, D113): the
 * session's link, under this playground's reason and the kernel's admission, and the engine's one
 * session, shared by its playgrounds. A run's `initialize` waits for that session's
 * (`initialized`).
 */
function serverEngine(me: Parts, l: Connection): ServerEngine {
  const why = makeWhy(me, "auto");
  const { manifest } = l.package;
  const link: LspLink = Object.freeze({
    call: l.call,
    on: l.on,
    initialize: (params: Readonly<Record<string, unknown>>, timeoutMs: number) =>
      l.initialize(params, why, { timeoutMs }),
    sync: (message: DocumentSync, text?: string) => sync(me, l, message, text),
  });
  return Object.freeze({
    link,
    uri: l.uri,
    languageId: manifest.languageId ?? manifest.id,
    shared: <T>(make: () => Promise<T>, close: (made: Promise<T>) => void): Promise<T> => {
      const started = l.shared("lsp-session", make, close);
      // The server is initialized, for what asks next (a run's `initialize`).
      const initialized = started.then(() => undefined);
      initialized.catch(() => {});
      l.shared("lsp-initialized", () => initialized);
      // A session that failed to start is made again by the next ask.
      started.catch(() => {
        l.unshare("lsp-session", started);
        l.unshare("lsp-initialized", initialized);
      });
      return started;
    },
    without: () => l.failure !== undefined && reachesRemote(l, "lsp"),
    start: () => l.start("lsp", makeWhy(me, "auto"), { roles: ["lsp"] }),
  });
}

export function uri(me: Parts): string {
  return me.session.conn?.uri ?? `playground:///${me.id}/main`;
}

/**
 * The server initialized for what runs without a session (below the `full` rung, or a
 * package with no `lsp` worker): the host's `initialize` and nothing more, once per engine.
 * The worker reads the document it runs from what the page told it.
 */
function initialized(me: Parts, l: Connection): Promise<void> {
  const why = makeWhy(me, "auto");
  const locale = me.options.locale;
  return l.shared("lsp-initialized", () => {
    const made = l
      .initialize(
        {
          processId: null,
          rootUri: null,
          ...(isLocaleTag(locale) ? { locale } : {}),
          capabilities: {
            experimental: {
              // The host features are the kernel's to name, by what something serves (D141).
              playground: { version: PROTOCOL_VERSION, kinds: [...PAGE_KINDS] },
            },
          },
        },
        why,
        // What a run needs. A language server that did not start (its remote refused) is no
        // part of it, and one that did is told with the others.
        { roles: ["outputs"] },
      )
      .then(() => undefined);
    made.catch(() => l.unshare("lsp-initialized", made));
    return made;
  });
}

/**
 * Tells the server the document before a run. With a session the editor tells it its text
 * itself, and without an editor the model does; with none the model opens the document
 * and changes it, as the session would. A text the kernel holds back stays unsent, for the next
 * sync that passes. Where only what goes with the text changed (D179), the same text is told again,
 * so that the server checks it with that.
 */
export async function syncHeadless(me: Parts): Promise<void> {
  const text = composedDocument(me).text;
  const bySession = () => me.hosts.server?.sync(text, contextMoved(me, text));
  if (bySession()) return;
  const l = me.session.conn;
  if (!l) return;
  if (l.state.kind !== "ready") return;
  await initialized(me, l);
  // The playground went to another engine meanwhile: that one is told, once it is reached.
  if (me.session.conn !== l || me.session.placing) return;
  // Nor twice: the session may have taken the document over meanwhile.
  if (bySession()) return;
  const held = me.session.headless;
  if (!held) {
    const { id, languageId = id } = l.package.manifest;
    const params = { textDocument: { uri: uri(me), languageId, version: 1, text } };
    const opened = sync(me, l, { method: "textDocument/didOpen", params }, text);
    if (opened) me.session.headless = { version: 1, text };
  } else if (held.text !== text || contextMoved(me, text)) {
    const version = held.version + 1;
    const params = { textDocument: { uri: uri(me), version }, contentChanges: [{ text }] };
    const sent = sync(me, l, { method: "textDocument/didChange", params }, text);
    if (sent) me.session.headless = { version, text };
  }
}

/**
 * Tells the worker about this document's text. Text the reader has not admitted (a foreign
 * change after their press), or a foreign text bound for the site's remote that the reader did
 * not agree to, is not sent: the kernel refuses it, and the worker keeps the text it has (D115).
 * `text` is the whole text the message leaves, none for a close: what goes with it is told too, and
 * the kernel takes both or neither (D179). Whether it was sent.
 */
export function sync(me: Parts, l: Connection, message: DocumentSync, text?: string): boolean {
  const context = text === undefined ? undefined : documentContext(me, text);
  try {
    const keys = context && context.files.length > 0 ? besideKeys(me) : undefined;
    l.sync(message, makeWhy(me, "auto", keys), context);
  } catch (error) {
    if (!heldBack(error)) throw error;
    return false;
  }
  me.session.told =
    "version" in message.params.textDocument ? message.params.textDocument.version : undefined;
  me.session.heard = JSON.stringify(context);
  unreadFiles(me, context?.files ?? []);
  return true;
}

/** Whether the kernel held a text back: not admitted, or not agreed to for the site's remote. */
const heldBack = (error: unknown): boolean =>
  error instanceof PlaygroundError && /^(foreign-code|remote-consent)$/.test(error.code);

/** Whether `text` goes with another context than the worker last heard. */
const contextMoved = (me: Parts, text: string): boolean =>
  JSON.stringify(documentContext(me, text)) !== me.session.heard;

/**
 * The press behind `by` admits a foreign text for a check with the files beside it (D179), if any, as the
 * language server is told both; the reader's agreement to the site's remote, asked for next, is
 * then for both too, and the kernel knows which text that is. A press on Run (`run`) admits both for a run as well: a server that joins is
 * told both (D178). What else the press does is judged by itself.
 */
export function admitBeside(me: Parts, l: Connection, by: By, run = false): void {
  try {
    l.admission[run ? "admit" : "check"](makeWhy(me, by, besideKeys(me)));
  } catch (error) {
    if (!heldBack(error)) throw error;
  }
}

/**
 * Tells the workers the document before a row that admits `check` (`CorePort.sync`, D95): a foreign
 * text is admitted for a check under `by` first, so that the sync after it passes; a refusal
 * throws `foreign-code` before anything is sent.
 */
export async function syncForCheck(me: Parts, by: By): Promise<void> {
  const l = me.session.conn;
  if (l?.state.kind !== "ready") return;
  admitBeside(me, l, by);
  l.admission.check(makeWhy(me, by));
  await syncHeadless(me);
}

/** The document as the model told it, handed to the session that takes it over; none once it has. */
export function takeHeadless(me: Parts): HeldDocument | undefined {
  const held = me.session.headless;
  me.session.headless = undefined;
  return held;
}

export async function activate(me: Parts, options?: { by?: By }): Promise<void> {
  const by = byOf("activate", options);
  await activateFor(me, "lsp", by, (by) => me.model.activate({ by }));
}

/** `CorePort.activateFor`. */
export async function activateFor(
  me: Parts,
  role: Role,
  by: By,
  again: (by: Event) => Promise<unknown>,
): Promise<boolean> {
  if (me.disposed) throw disposedError();
  try {
    return await started(me, role, by, again);
  } catch (error) {
    throw me.disposed ? disposedError() : error;
  }
}

async function started(
  me: Parts,
  role: Role,
  by: By,
  again: (by: Event) => Promise<unknown>,
): Promise<boolean> {
  begin(me);
  askAgain(me);
  me.session.activated = true;
  // Another playground may have the engine they share loading already: this one waits for it now too.
  refresh(me);
  wantsServer(me);
  // Their press may come before the package, which says where its workers run, and before the feature that asks them.
  await me.session.ready;
  await installed(me);
  if (me.disposed) throw disposedError();
  // A worker on the site's remote starts with the press that agrees to check the code there (D125).
  const conn = me.session.placing ? await placed(me) : me.session.conn;
  if (me.disposed) throw disposedError();
  if (conn) {
    admitBeside(me, conn, by);
    const kind = conn.admission.reader(by) ? "reader" : "site";
    if (holds(me, conn, kind, by, role, again)) return false;
  }
  askServerAgain(me);
  const controller = new AbortController();
  const l = await engineReady(me, START_STEP_MS, controller.signal, "lsp", by).catch((e) => {
    throw asError(e);
  });
  // The connection may be here only now, or be another.
  admitBeside(me, l, by);
  // On an engine that ran already no start asked for this text: the press admits it for a check.
  const pressed = l.admission.reader(by);
  if (pressed) l.admission.check(makeWhy(me, by));
  await needEditor(me).catch(() => undefined);
  await connect(me, l, true);
  await me.hosts.server?.settled();
  // A session that was there held the text back until this press.
  if (pressed && me.hosts.server?.open()) await syncHeadless(me);
  return true;
}
