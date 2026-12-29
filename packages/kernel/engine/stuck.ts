/**
 * A text that its language does not come out of (docs/plan.md D208, D233). A language that computes the
 * program in order to check it stands still in one that has no end, or crashes at one, and with it each
 * playground of the page that shares the worker. The restart that follows tells the new worker the other
 * documents, and this one only once it changes or somebody asks for it.
 *
 * - **Which text** is known from the line of what the worker was given (`../line.ts`): when a request
 *   is given up, the worker is at the first text or question before it, or at the request itself.
 *   Where that is a run, the program is at fault and no text. A crash is judged by the same line, at
 *   the first one: a wrong guess costs one playground its marks until the next key, and waiting for a
 *   second crash would cost every playground of the page a restart. The exception is an older text that the
 *   worker left, before a newer one of its document: no text is held back then, and the second restart finds it.
 * - **When.** At a crash; else only where the workers restart anyway, for a request that is over, and only if the
 *   worker said nothing for `CHECK_MS`. A run that waits behind another document's text, or behind an older one of
 *   its own document, has that long.
 *   A text that was given again needs no such time: it was judged before.
 * - **Until when.** A change of the text or the files beside it, or a request with `anew`, tells the
 *   worker the document as one that it has not got. Until then a query about it ends with
 *   `ContentModified`, and a run with `Timeout`, or with what the worker said as it crashed.
 * - **Who is not told** is the worker that serves `lsp`. A package whose outputs have a worker of
 *   their own runs the document as before.
 */

import {
  type DocumentContext,
  ErrorCodes,
  type Id,
  METHOD,
  type Method,
  notification,
  PlaygroundError,
  type Role,
} from "../../protocol/index.ts";
import { member } from "../../protocol/freeze.ts";
import type { Given } from "../line.ts";
import { checks, type RoutedWorker, type Router } from "../router.ts";
import {
  contextParams,
  type Judge,
  type OpenDocument,
  opening,
  trackDocument,
} from "./documents.ts";
import type { EngineParts } from "./parts.ts";
import { RpcError, Timeout } from "./rows.ts";

/**
 * How long the worker says nothing until the text it is at counts as one without an end, in ms. Not
 * less, for the first check on a slow machine takes its time; not more, for somebody waits behind it.
 */
export const CHECK_MS = 30_000;

/**
 * Whether a worker is told of a document: not the one that checks, of a text that it did not come out of; nor
 * one on the site's remote, of a text that stays in the browser (D249).
 */
const takes = (doc: OpenDocument, worker: RoutedWorker): boolean =>
  !(doc.stuck === "held" && checks(worker)) && !(doc.here && worker.remote);

/**
 * Whether a message of `row` goes to a worker on the site's remote about a document that stays in the browser. Of a row
 * that goes to one worker, by its role: one about a document that goes to all is told by `tellDocument`, which picks them.
 */
export function staysHere(me: EngineParts, row: Method, params: unknown): boolean {
  const uri = row.document?.(params as never);
  if (uri === undefined || !me.documents.open.get(uri)?.here) return false;
  const workers = me.workers.generation.router?.those() ?? [];
  // Where none serves the role, the first one gets it (`Router`).
  const to = workers.find(({ serves }) => serves.includes(row.role as Role)) ?? workers[0];
  return to?.remote === true;
}

/** The document of a message of `row`, if the worker it goes to was not given the text. */
export function heldBack(me: EngineParts, row: Method, params: unknown): string | undefined {
  const uri = row.document?.(params as never);
  if (uri === undefined || me.documents.open.get(uri)?.stuck !== "held") return undefined;
  const to = me.engine.manifest.workers.find(({ serves }) => serves.includes(row.role as Role));
  return to && checks(to) ? uri : undefined;
}

/**
 * The document whose text the worker did not come out of, now that the request `id` is given up;
 * none where the worker is at something else, or was silent for less than `ms`. The restart that
 * follows holds its text back, unless it changed since: the text as it is now was not tried yet.
 */
export function blame(me: EngineParts, id: Id, ms = CHECK_MS): string | undefined {
  const { router } = me.workers.generation;
  const at = router?.before(id);
  const doc = at && me.documents.open.get(at.uri);
  if (!router || !doc || (!doc.stuck && router.line.silent < ms)) return undefined;
  hold(me, at);
  return at.uri;
}

/**
 * Whether the worker that checks was at a document's text, or at a question about one, when it ended
 * with `crash`. The restart that follows holds the text back, as after `blame`.
 */
export function blameCrash(me: EngineParts, crash: PlaygroundError): boolean {
  const at = me.workers.generation.router?.line.crashedAt;
  if (at) hold(me, at, crash);
  return at !== undefined;
}

/** Holds the text that the worker was at back from the next one, unless it changed since. */
function hold(me: EngineParts, { uri, version }: Given, crash?: PlaygroundError): void {
  const doc = me.documents.open.get(uri);
  if (!doc || version < doc.since) return;
  doc.stuck = "held";
  doc.crash = crash;
}

/**
 * What the run `id` of the document `uri` waits behind though it is not the run's own: another document's text, or
 * an older one than the run's, which its document has since the version `since`.
 */
export function ahead(
  me: EngineParts,
  id: Id,
  uri: string | undefined,
  since: number,
): Given | undefined {
  const { router } = me.workers.generation;
  const at = router?.before(id);
  return at && (at.uri !== uri || router?.line.overtaken(at, since)) ? at : undefined;
}

/** How much longer that run waits for it, in ms. */
export function behind(me: EngineParts, id: Id, uri: string | undefined, since: number): number {
  const at = ahead(me, id, uri, since);
  const { router } = me.workers.generation;
  if (!router || !at || me.documents.open.get(at.uri)?.stuck) return 0;
  return CHECK_MS - router.line.silent;
}

/**
 * Before a request of `row` goes to a worker that was not given its document: with `anew` it is
 * given it now, else the request ends here. One about a text that stays in the browser ends here always.
 */
export function give(me: EngineParts, row: Method, params: unknown, anew = false): void {
  if (staysHere(me, row, params)) {
    const stays = `${row.name}: the reader has not turned to this playground, so its text stays in the browser`;
    throw row.admits === "none"
      ? new RpcError(ErrorCodes.ContentModified, stays)
      : new PlaygroundError("remote-consent", stays);
  }
  const uri = heldBack(me, row, params);
  const doc = uri === undefined ? undefined : me.documents.open.get(uri);
  if (uri === undefined || !doc) return;
  const why = `${row.name}: checking ${uri} did not end, and waits for a change`;
  if (!anew)
    throw row.admits === "run"
      ? (doc.crash ?? new Timeout(why, undefined, CHECK_MS))
      : new RpcError(ErrorCodes.ContentModified, why);
  doc.stuck = "again";
  open(me, uri, me.workers.generation.router?.those(true) ?? []);
}

/**
 * Sends `workers` what one of `opening()`'s rows says of a document. One on the site's remote is not told what the
 * outputs are set to (D265): the reader agreed to a check of their code there, and nothing here says whether a value
 * is the page's or theirs.
 */
function tell(
  router: Router | undefined,
  workers: readonly RoutedWorker[],
  row: Method,
  params: unknown,
): void {
  const { settings, ...rest } = params as { settings?: unknown };
  const away = settings === undefined ? [] : workers.filter((worker) => worker.remote);
  router?.sendTo(
    workers.filter((worker) => !away.includes(worker)),
    notification(row.name, params),
  );
  router?.sendTo(away, notification(row.name, rest));
}

/** Tells `workers` a document that they were not given. */
function open(me: EngineParts, uri: string, workers: readonly RoutedWorker[]): void {
  const { router } = me.workers.generation;
  for (const { row, params } of opening(me.documents, uri)) tell(router, workers, row, params);
  // The page asks again whether the document is stuck: once who told the text knows that it was sent.
  queueMicrotask(() => {
    for (const heard of [...me.files.listeners]) heard();
  });
}

/** Tells `workers` that a document is closed. */
function shut(me: EngineParts, uri: string, workers: readonly RoutedWorker[]): void {
  const params = { textDocument: { uri } };
  if (workers.length > 0)
    me.workers.generation.router?.sendTo(workers, notification(METHOD.didClose.name, params));
}

/**
 * Keeps what a message of `row` says of a document (`trackDocument`) and tells the workers that may have
 * it (`takes`). One that was not given the document, and may have it now, gets it whole; for one on the
 * site's remote that may have it no more, it is closed.
 */
export function tellDocument(
  me: EngineParts,
  row: Method,
  params: unknown,
  admit?: Judge,
  context?: DocumentContext,
): void {
  const { documents, engine } = me;
  const uri = String(member(params, "textDocument", "uri"));
  const { router, replaying } = me.workers.generation;
  // A restart's replay tells the documents as they are now.
  const workers = replaying ? [] : (router?.those() ?? []);
  const known = documents.open.get(uri);
  const text = known?.text;
  const had = workers.filter((worker) => (known ? takes(known, worker) : !worker.remote));
  /** What was judged of a text that nobody told before: `documents` keeps none of it. */
  let here = false;
  const judge: Judge | undefined =
    admit &&
    ((held) => {
      const its = admit(held);
      here = its === "here";
      return its;
    });
  const moved = trackDocument(documents, engine.manifest, row, params, judge, context);
  const doc = documents.open.get(uri);
  const edited = row === METHOD.didChange && doc !== undefined && doc.text !== text && !doc.here;
  if (edited) me.workers.atRemote?.usedBy(me, "every");
  if (!router || replaying) return;
  const message = notification(row.name, params);
  if (row === METHOD.didClose) {
    router.sendTo(had, message);
    return;
  }
  const may = workers.filter((worker) => (doc ? takes(doc, worker) : !(here && worker.remote)));
  const to = known ? may.filter((worker) => had.includes(worker)) : may;
  const told = moved ? contextParams(documents, uri) : undefined;
  if (told) tell(router, to, METHOD.documentContext, told);
  router.sendTo(to, message, doc?.text);
  const fresh = may.filter((worker) => !to.includes(worker));
  if (fresh.length > 0) open(me, uri, fresh);
  shut(
    me,
    uri,
    had.filter((worker) => worker.remote && known && !may.includes(worker)),
  );
  // One that sleeps is told the text as it joins (D240).
  if (edited) me.workers.atRemote?.wake(me);
}

/**
 * Whether a document's text stays in the browser from now on (`OpenDocument.here`), or may go to the site's
 * remote too: its workers are then told it whole, and else that it is closed.
 */
export function keepHere(me: EngineParts, uri: string, here: boolean): void {
  const doc = me.documents.open.get(uri);
  if (!doc || doc.here === here) return;
  const { router, replaying } = me.workers.generation;
  // Before its `initialize` a worker takes no document, and a restart's replay tells them as they are now.
  const told = me.workers.initialize !== undefined && !replaying;
  const away = told ? (router?.those() ?? []).filter((worker) => worker.remote) : [];
  const had = away.filter((worker) => takes(doc, worker));
  doc.here = here;
  const may = away.filter((worker) => takes(doc, worker));
  if (may.length > 0) open(me, uri, may);
  if (here) shut(me, uri, had);
}

/** Tells the workers that start again the open documents, or `only` the one that joins them, each those that it may have. */
export function replay(me: EngineParts, only?: RoutedWorker): void {
  const { router } = me.workers.generation;
  const all = only ? [only] : (router?.those() ?? []);
  for (const [uri, doc] of me.documents.open)
    for (const { row, params } of opening(me.documents, uri))
      tell(
        router,
        all.filter((worker) => takes(doc, worker)),
        row,
        params,
      );
}
