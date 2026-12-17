/**
 * The engine's copy of the open documents (docs/plan.md D133): each one's text as the workers last
 * heard it. It is written where a text is told, once that is admitted, and a worker that joins or
 * restarts is told the documents from it. Admission reads it before anything is sent (D149), so
 * the page keeps one before the engine's code is loaded (D141).
 */

import { type Manifest, METHOD, type Method } from "../../protocol/index.ts";
import { applyChanges, type Position as Pos } from "../../protocol/text.ts";

/** The documents the workers were told of. */
export class DocumentsState {
  readonly open = new Map<string, { languageId: string; version: number; text: string }>();
}

/** The open documents, as `didOpen` tells them. */
export function openDocuments(documents: DocumentsState) {
  return [...documents.open].map(([uri, doc]) => ({ textDocument: { uri, ...doc } }));
}

/**
 * Keeps what a message of `row` tells of a document of `manifest`'s language. `admit` gets the text
 * the workers will hold before anything changes, and refuses it by throwing: undefined where a
 * change starts from a text nobody told.
 */
export function trackDocument(
  documents: DocumentsState,
  manifest: Manifest,
  row: Method | undefined,
  params: unknown,
  admit: (text: string | undefined) => void = () => {},
): void {
  const p = params as {
    textDocument?: { uri?: string; languageId?: string; version?: number; text?: string };
    contentChanges?: { text: string; range?: { start: Pos; end: Pos } }[];
  };
  const uri = p?.textDocument?.uri;
  if (typeof uri !== "string") return;
  const { languageId = manifest.languageId ?? manifest.id, version } = p.textDocument ?? {};
  if (row === METHOD.didOpen) {
    const text = p.textDocument?.text ?? "";
    admit(text);
    documents.open.set(uri, { languageId, version: version ?? 0, text });
  } else if (row === METHOD.didChange) {
    const doc = documents.open.get(uri);
    const changes = p.contentChanges ?? [];
    const known = doc !== undefined || changes.some((change) => !change.range);
    const text = known ? applyChanges(doc?.text ?? "", changes) : undefined;
    admit(text);
    if (!doc || text === undefined) return;
    doc.text = text;
    doc.version = version ?? doc.version + 1;
  } else if (row === METHOD.didClose) documents.open.delete(uri);
}
