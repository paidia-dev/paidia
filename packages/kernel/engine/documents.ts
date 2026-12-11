/**
 * The engine's copy of the open documents (docs/plan.md D133): each one's text as the workers last
 * heard it. It is written where a text is told, once that is admitted, and a worker that joins or
 * restarts is told the documents from it.
 */

import { METHOD, type Method } from "../../protocol/index.ts";
import { applyChanges, type Position as Pos } from "../../protocol/text.ts";
import type { EngineParts } from "./parts.ts";

/** The documents the workers were told of. */
export class DocumentsState {
  readonly open = new Map<string, { languageId: string; version: number; text: string }>();
}

/** The open documents, as `didOpen` tells them. */
export function openDocuments(me: EngineParts) {
  return [...me.documents.open].map(([uri, doc]) => ({ textDocument: { uri, ...doc } }));
}

export function trackDocument(
  me: EngineParts,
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
  const { languageId = me.engine.manifest.languageId ?? me.engine.manifest.id, version } =
    p.textDocument ?? {};
  if (row === METHOD.didOpen) {
    const text = p.textDocument?.text ?? "";
    admit(text);
    me.documents.open.set(uri, { languageId, version: version ?? 0, text });
  } else if (row === METHOD.didChange) {
    const doc = me.documents.open.get(uri);
    const changes = p.contentChanges ?? [];
    const known = doc !== undefined || changes.some((change) => !change.range);
    const text = known ? applyChanges(doc?.text ?? "", changes) : undefined;
    admit(text);
    if (!doc || text === undefined) return;
    doc.text = text;
    doc.version = version ?? doc.version + 1;
  } else if (row === METHOD.didClose) me.documents.open.delete(uri);
}
