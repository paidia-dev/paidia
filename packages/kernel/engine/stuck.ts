/**
 * A text that its language does not come out of (docs/plan.md D208). A language that computes the
 * program in order to check it stands still in one that has no end, and with it each playground of
 * the page that shares the worker. The restart that ends it tells the new worker the other
 * documents, and this one only once it changes or somebody asks for it.
 *
 * - **Which text** is known from the line of what the worker was given (`../line.ts`): when a request
 *   is given up, the worker is at the first text or question before it, or at the request itself.
 *   Where that is a run, the program is at fault and no text.
 * - **When.** Only where the workers restart anyway, for a request that is over, and only if the
 *   worker said nothing for `CHECK_MS`. A run that waits behind another document's text has that long.
 *   A text that was given again needs no such time: it was judged before.
 * - **Until when.** A change of the text or the files beside it, or a request with `anew`, tells the
 *   worker the document as one that it has not got. Until then a query about it ends with
 *   `ContentModified`, and a run with `Timeout`.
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
  type Role,
} from "../../protocol/index.ts";
import { member } from "../../protocol/freeze.ts";
import { checks, type RoutedWorker } from "../router.ts";
import { contextParams, opening, trackDocument } from "./documents.ts";
import type { EngineParts } from "./parts.ts";
import { RpcError, Timeout } from "./rows.ts";

/**
 * How long the worker says nothing until the text it is at counts as one without an end, in ms. Not
 * less, for the first check on a slow machine takes its time; not more, for somebody waits behind it.
 */
export const CHECK_MS = 30_000;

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
 * follows holds its text back.
 */
export function blame(me: EngineParts, id: Id, ms = CHECK_MS): string | undefined {
  const { router } = me.workers.generation;
  const at = router?.before(id);
  const doc = at && me.documents.open.get(at.uri);
  // A text that changed since was not tried yet.
  if (!router || !doc || at.version < doc.since) return undefined;
  if (!doc.stuck && router.line.silent < ms) return undefined;
  doc.stuck = "held";
  return at.uri;
}

/** How much longer the run `id` of the document `uri` waits for the text of another one, in ms. */
export function behind(me: EngineParts, id: Id, uri: string | undefined): number {
  const { router } = me.workers.generation;
  const at = router?.before(id);
  if (!router || !at || at.uri === uri || me.documents.open.get(at.uri)?.stuck) return 0;
  return CHECK_MS - router.line.silent;
}

/**
 * Before a request of `row` goes to a worker that was not given its document: with `anew` it is
 * given it now, else the request ends here.
 */
export function give(me: EngineParts, row: Method, params: unknown, anew = false): void {
  const uri = heldBack(me, row, params);
  const doc = uri === undefined ? undefined : me.documents.open.get(uri);
  if (uri === undefined || !doc) return;
  const why = `${row.name}: checking ${uri} did not end, and waits for a change`;
  if (!anew)
    throw row.admits === "run"
      ? new Timeout(why, undefined, CHECK_MS)
      : new RpcError(ErrorCodes.ContentModified, why);
  doc.stuck = "again";
  open(me, uri);
}

/** Tells the worker that checks a document that it was not given. */
function open(me: EngineParts, uri: string): void {
  const { router } = me.workers.generation;
  for (const { row, params } of opening(me.documents, uri))
    router?.sendTo(router.those(true), notification(row.name, params));
  // The page asks again whether the document is stuck: once who told the text knows that it was sent.
  queueMicrotask(() => {
    for (const heard of [...me.files.listeners]) heard();
  });
}

/**
 * Keeps what a message of `row` says of a document (`trackDocument`) and tells the workers. A worker
 * that was not given the document gets it whole once it changed.
 */
export function tellDocument(
  me: EngineParts,
  row: Method,
  params: unknown,
  admit?: (text: string | undefined) => void,
  context?: DocumentContext,
): void {
  const { documents, engine } = me;
  const uri = String(member(params, "textDocument", "uri"));
  const isHeld = () => documents.open.get(uri)?.stuck === "held";
  const held = isHeld();
  const moved = trackDocument(documents, engine.manifest, row, params, admit, context);
  const { router, replaying } = me.workers.generation;
  // A restart's replay tells the documents as they are now.
  if (!router || replaying) return;
  const to = held ? router.those(false) : router.those();
  const told = moved ? contextParams(documents, uri) : undefined;
  if (told) router.sendTo(to, notification(METHOD.documentContext.name, told));
  router.sendTo(to, notification(row.name, params));
  if (held && !isHeld()) open(me, uri);
}

/** Tells the workers that start again the open documents, or `only` the one that joins them. */
export function replay(me: EngineParts, only?: RoutedWorker): void {
  const { router } = me.workers.generation;
  const all = only ? [only] : (router?.those() ?? []);
  for (const [uri, { stuck }] of me.documents.open)
    for (const { row, params } of opening(me.documents, uri))
      router?.sendTo(
        stuck === "held" ? all.filter((worker) => !checks(worker)) : all,
        notification(row.name, params),
      );
}
