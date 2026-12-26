/**
 * The engine's copy of the open documents (docs/plan.md D133): each one's text as the workers last
 * heard it, with what goes with it (its context, D179). It is written where a text is told, once
 * that is admitted, and a worker that joins or restarts is told the documents from it. Admission
 * reads it before anything is sent (D149), so the page keeps one before the engine's code is
 * loaded (D141).
 */

import {
  type DocumentContext,
  type DocumentContextParams,
  type Manifest,
  METHOD,
  type Method,
  NO_CONTEXT,
  type PlaygroundError,
} from "../../protocol/index.ts";
import { applyChanges, type Position as Pos } from "../../protocol/text.ts";

/** A document the workers were told of. */
export interface OpenDocument {
  readonly languageId: string;
  version: number;
  text: string;
  /** What goes with the text; `NO_CONTEXT` where nobody gave any. */
  context: DocumentContext;
  /** The version its text and what goes with it came with: a later one says the same again. */
  since: number;
  /**
   * The language did not come out of this text (D208, D233, `./stuck.ts`): the worker that checks is not
   * told it (`held`), or was once more because somebody asked (`again`). Gone with the next change.
   */
  stuck?: "held" | "again" | undefined;
  /** What the worker said, if it is `held` because the worker crashed at it. */
  crash?: PlaygroundError | undefined;
  /**
   * Only the workers in the browser are told of it: its text may not go to the site's remote, since the reader
   * has not turned to its playground (D249).
   */
  here: boolean;
}

/**
 * Judges the text the workers will hold (undefined where a change starts from a text nobody told), before
 * anything changes: it throws to refuse it, and answers `"here"` to keep it from the site's remote alone.
 */
export type Judge = (text: string | undefined) => "here" | undefined;

/** The documents the workers were told of. */
export class DocumentsState {
  readonly open = new Map<string, OpenDocument>();
}

/** A document's context as the workers are told it, for its version now. */
export function contextParams(
  documents: DocumentsState,
  uri: string,
): DocumentContextParams | undefined {
  const { context, version } = documents.open.get(uri) ?? {};
  return context && version !== undefined
    ? { ...context, textDocument: { uri, version } }
    : undefined;
}

/** What a worker that has not got the document is told of it: its context, if it has one, then its text. */
export function opening(
  documents: DocumentsState,
  uri: string,
): { row: Method; params: unknown }[] {
  const doc = documents.open.get(uri);
  if (!doc) return [];
  const { languageId, version, text } = doc;
  const none = alike(documents.open.get(uri)?.context ?? NO_CONTEXT, NO_CONTEXT);
  const context = none ? undefined : contextParams(documents, uri);
  return [
    ...(context ? [{ row: METHOD.documentContext as Method, params: context }] : []),
    {
      row: METHOD.didOpen as Method,
      params: { textDocument: { uri, languageId, version, text } },
    },
  ];
}

/** Whether two contexts say the same. */
const alike = (a: DocumentContext, b: DocumentContext): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Keeps what a message of `row` tells of a document of `manifest`'s language, once `admit` judged it.
 * The text comes with its `context`, or with none; says
 * whether the workers are to be told a context first: another than they have.
 */
export function trackDocument(
  documents: DocumentsState,
  manifest: Manifest,
  row: Method | undefined,
  params: unknown,
  admit: Judge = () => undefined,
  context: DocumentContext = NO_CONTEXT,
): boolean {
  const p = params as {
    textDocument?: { uri?: string; languageId?: string; version?: number; text?: string };
    contentChanges?: { text: string; range?: { start: Pos; end: Pos } }[];
  };
  const uri = p?.textDocument?.uri;
  if (typeof uri !== "string") return false;
  const { languageId = manifest.languageId ?? manifest.id, version } = p.textDocument ?? {};
  if (row === METHOD.didOpen) {
    const text = p.textDocument?.text ?? "";
    const here = admit(text) === "here";
    const before = documents.open.get(uri);
    const now = version ?? 0;
    const same = before?.text === text && alike(before.context, context);
    documents.open.set(uri, {
      languageId,
      version: now,
      text,
      context,
      since: same ? Math.min(before.since, now) : now,
      stuck: same ? before.stuck : undefined,
      crash: same ? before.crash : undefined,
      here,
    });
    // Opened again: the workers still have what went with it before, if anything did.
    return [before?.context ?? NO_CONTEXT, context].some((c) => !alike(c, NO_CONTEXT));
  }
  if (row === METHOD.didChange) {
    const doc = documents.open.get(uri);
    const changes = p.contentChanges ?? [];
    const known = doc !== undefined || changes.some((change) => !change.range);
    const text = known ? applyChanges(doc?.text ?? "", changes) : undefined;
    const here = admit(text) === "here";
    if (!doc || text === undefined) return false;
    doc.here = here;
    const moved = !alike(context, doc.context);
    const changed = moved || text !== doc.text;
    doc.text = text;
    doc.version = version ?? doc.version + 1;
    if (moved) doc.context = context;
    if (changed) {
      doc.since = doc.version;
      doc.stuck = undefined;
    }
    return moved;
  }
  if (row === METHOD.didClose) documents.open.delete(uri);
  return false;
}
