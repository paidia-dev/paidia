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
} from "../../protocol/index.ts";
import { applyChanges, type Position as Pos } from "../../protocol/text.ts";

/** The documents the workers were told of. */
export class DocumentsState {
  readonly open = new Map<
    string,
    { languageId: string; version: number; text: string; context: DocumentContext | undefined }
  >();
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

/** What a worker that starts is told of the open documents: of each its context, if it has one, then its text. */
export function openDocuments(documents: DocumentsState): { row: Method; params: unknown }[] {
  return [...documents.open].flatMap(([uri, { languageId, version, text }]) => {
    const context = contextParams(documents, uri);
    return [
      ...(context ? [{ row: METHOD.documentContext as Method, params: context }] : []),
      {
        row: METHOD.didOpen as Method,
        params: { textDocument: { uri, languageId, version, text } },
      },
    ];
  });
}

/**
 * Keeps what a message of `row` tells of a document of `manifest`'s language. `admit` gets the text
 * the workers will hold before anything changes, and refuses it by throwing: undefined where a
 * change starts from a text nobody told. The text comes with its `context`, or with none; says
 * whether the workers are to be told a context first: another than they have.
 */
export function trackDocument(
  documents: DocumentsState,
  manifest: Manifest,
  row: Method | undefined,
  params: unknown,
  admit: (text: string | undefined) => void = () => {},
  context?: DocumentContext,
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
    admit(text);
    // Opened again without one: the workers still have what went with it before.
    const next = context ?? (documents.open.get(uri)?.context && NO_CONTEXT);
    documents.open.set(uri, { languageId, version: version ?? 0, text, context: next });
    return next !== undefined;
  }
  if (row === METHOD.didChange) {
    const doc = documents.open.get(uri);
    const changes = p.contentChanges ?? [];
    const known = doc !== undefined || changes.some((change) => !change.range);
    const text = known ? applyChanges(doc?.text ?? "", changes) : undefined;
    admit(text);
    if (!doc || text === undefined) return false;
    doc.text = text;
    doc.version = version ?? doc.version + 1;
    const next = context ?? (doc.context && NO_CONTEXT);
    if (JSON.stringify(next) === JSON.stringify(doc.context)) return false;
    doc.context = next;
    return true;
  }
  if (row === METHOD.didClose) documents.open.delete(uri);
  return false;
}
