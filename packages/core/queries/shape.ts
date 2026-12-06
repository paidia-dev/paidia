/**
 * What a language server answers, checked and reduced to the fields this host
 * reads (docs/plan.md D85). A package's server is untrusted: a reader's program
 * can make it say anything, so every answer is validated here before the session
 * hands it on, and what does not fit is dropped, not guessed. No DOM, no
 * CodeMirror.
 */
import type { Position, Range } from "../../protocol/index.ts";

/** The most entries of one list an answer may carry. */
const MAX_ITEMS = 10_000;

export interface Markup {
  kind: "markdown" | "plaintext";
  value: string;
}

export interface HoverAnswer {
  contents: Markup[];
  range?: Range;
}

export interface CompletionItem {
  label: string;
  /** LSP's `CompletionItemKind`. */
  kind?: number;
  detail?: string;
  documentation?: Markup;
  /** What goes in: `textEdit.newText`, else `insertText`, else the label; snippets reduced to text. */
  insertText: string;
  /** The range `insertText` replaces, when the server says (one range, in this document). */
  range?: Range;
  filterText?: string;
  sortText?: string;
  commitCharacters?: string[];
}

export interface CompletionAnswer {
  items: CompletionItem[];
  /** The list is partial: asking again as the word grows gives more. */
  incomplete: boolean;
}

export interface SignatureAnswer {
  signatures: {
    label: string;
    documentation?: Markup;
    parameters: { label: string | [number, number]; documentation?: Markup }[];
    activeParameter?: number;
  }[];
  activeSignature: number;
  activeParameter: number;
}

export interface Location {
  uri: string;
  range: Range;
}

export interface Highlight {
  range: Range;
  kind: "text" | "read" | "write";
}

export interface FoldingRange {
  startLine: number;
  endLine: number;
  startCharacter?: number;
  endCharacter?: number;
  kind?: string;
}

export interface InlayHintAnswer {
  position: Position;
  /** The label's parts joined. */
  label: string;
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
}

export interface TextEdit {
  range: Range;
  newText: string;
}

/** A workspace edit as text edits per document; `unsupported` when it also creates, renames or deletes files. */
export interface WorkspaceEdit {
  changes: Record<string, TextEdit[]>;
  unsupported: boolean;
}

export interface CodeAction {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  edit?: WorkspaceEdit;
  /** It carries a `command` (which this host never runs); with no `edit` it is not offered. */
  hasCommand: boolean;
  /** For `codeAction/resolve`: the server's own object. */
  raw: Record<string, unknown>;
  /** The server answers `codeAction/resolve` for it, as it has no `edit` yet. */
  needsResolve: boolean;
}

export interface SemanticToken {
  line: number;
  character: number;
  length: number;
  /** The legend's name for the token's type. */
  type: string;
}

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Obj)
    : undefined;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value.slice(0, MAX_ITEMS) : [];
}

function uint(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function position(value: unknown): Position | undefined {
  const o = obj(value);
  return o && uint(o["line"]) && uint(o["character"])
    ? { line: o["line"], character: o["character"] }
    : undefined;
}

export function range(value: unknown): Range | undefined {
  const o = obj(value);
  const start = position(o?.["start"]);
  const end = position(o?.["end"]);
  return start && end ? { start, end } : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Markup from the forms LSP allows: a string, a `MarkupContent`, or a `MarkedString`. */
export function markup(value: unknown, fallback: Markup["kind"] = "plaintext"): Markup | undefined {
  if (typeof value === "string") return { kind: fallback, value };
  const o = obj(value);
  if (!o || typeof o["value"] !== "string") return undefined;
  if (typeof o["language"] === "string")
    return {
      kind: "markdown",
      value: `\`\`\`${o["language"].replace(/[^\w+#.-]/g, "")}\n${o["value"]}\n\`\`\``,
    };
  return { kind: o["kind"] === "markdown" ? "markdown" : "plaintext", value: o["value"] };
}

export function hover(raw: unknown): HoverAnswer | null {
  const o = obj(raw);
  if (!o) return null;
  const parts = Array.isArray(o["contents"]) ? list(o["contents"]) : [o["contents"]];
  // A bare string or marked string is Markdown, as LSP defines `MarkedString`.
  const contents = parts.flatMap((p) => markup(p, "markdown") ?? []).filter((m) => m.value !== "");
  if (contents.length === 0) return null;
  const r = range(o["range"]);
  return { contents, ...(r ? { range: r } : {}) };
}

/** A snippet reduced to the text it would insert: placeholders give their default, tab stops nothing. */
export function snippetText(snippet: string): string {
  return snippet
    .replace(/\\([\\$}])/g, "\uE000$1")
    .replace(/\$\{\d+:([^}]*)\}/g, "$1")
    .replace(/\$\{\d+\|([^,}|]*)[^}]*\}/g, "$1")
    .replace(/\$\{\d+\}|\$\d+/g, "")
    .replace(/\uE000(.)/g, "$1");
}

function completionItem(raw: unknown): CompletionItem | undefined {
  const o = obj(raw);
  const label = text(o?.["label"]);
  if (!o || label === undefined) return undefined;
  const edit = obj(o["textEdit"]);
  // `InsertReplaceEdit` has `replace` and `insert`; the replace range is what a word replaced means.
  const editRange = edit ? (range(edit["range"]) ?? range(edit["replace"])) : undefined;
  const inserted = text(edit?.["newText"]) ?? text(o["insertText"]) ?? label;
  const snippet = o["insertTextFormat"] === 2;
  const documentation = markup(o["documentation"]);
  const detail = text(o["detail"]);
  const commit = list(o["commitCharacters"]).filter((c): c is string => typeof c === "string");
  return {
    label,
    ...(uint(o["kind"]) ? { kind: o["kind"] } : {}),
    ...(detail ? { detail } : {}),
    ...(documentation ? { documentation } : {}),
    insertText: snippet ? snippetText(inserted) : inserted,
    ...(editRange ? { range: editRange } : {}),
    ...(text(o["filterText"]) ? { filterText: text(o["filterText"]) as string } : {}),
    ...(text(o["sortText"]) ? { sortText: text(o["sortText"]) as string } : {}),
    ...(commit.length > 0 ? { commitCharacters: commit } : {}),
  };
}

export function completion(raw: unknown): CompletionAnswer {
  const o = obj(raw);
  const source = Array.isArray(raw) ? raw : o?.["items"];
  return {
    items: list(source).flatMap((i) => completionItem(i) ?? []),
    incomplete: o?.["isIncomplete"] === true,
  };
}

export function signatureHelp(raw: unknown): SignatureAnswer | null {
  const o = obj(raw);
  if (!o) return null;
  const signatures = list(o["signatures"]).flatMap((s) => {
    const so = obj(s);
    const label = text(so?.["label"]);
    if (!so || label === undefined) return [];
    const documentation = markup(so["documentation"]);
    const parameters = list(so["parameters"]).flatMap((p) => {
      const po = obj(p);
      const l = po?.["label"];
      const pair =
        Array.isArray(l) && l.length === 2 && uint(l[0]) && uint(l[1])
          ? ([l[0], l[1]] as [number, number])
          : undefined;
      const parameterLabel = typeof l === "string" ? l : pair;
      if (!po || parameterLabel === undefined) return [];
      const doc = markup(po["documentation"]);
      return [{ label: parameterLabel, ...(doc ? { documentation: doc } : {}) }];
    });
    return [
      {
        label,
        ...(documentation ? { documentation } : {}),
        parameters,
        ...(uint(so["activeParameter"]) ? { activeParameter: so["activeParameter"] } : {}),
      },
    ];
  });
  if (signatures.length === 0) return null;
  const active = uint(o["activeSignature"])
    ? Math.min(o["activeSignature"], signatures.length - 1)
    : 0;
  return {
    signatures,
    activeSignature: active,
    activeParameter: uint(o["activeParameter"]) ? o["activeParameter"] : 0,
  };
}

/** `Location`, `Location[]` or `LocationLink[]` as locations. */
export function locations(raw: unknown): Location[] {
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list(items).flatMap((l) => {
    const o = obj(l);
    if (!o) return [];
    const uri = text(o["uri"]) ?? text(o["targetUri"]);
    const r = range(o["range"]) ?? range(o["targetSelectionRange"]) ?? range(o["targetRange"]);
    return uri !== undefined && r ? [{ uri, range: r }] : [];
  });
}

export function highlights(raw: unknown): Highlight[] {
  return list(raw).flatMap((h) => {
    const o = obj(h);
    const r = range(o?.["range"]);
    if (!o || !r) return [];
    return [{ range: r, kind: o["kind"] === 2 ? "read" : o["kind"] === 3 ? "write" : "text" }];
  });
}

export function foldingRanges(raw: unknown): FoldingRange[] {
  return list(raw).flatMap((f) => {
    const o = obj(f);
    if (!o || !uint(o["startLine"]) || !uint(o["endLine"]) || o["endLine"] < o["startLine"])
      return [];
    return [
      {
        startLine: o["startLine"],
        endLine: o["endLine"],
        ...(uint(o["startCharacter"]) ? { startCharacter: o["startCharacter"] } : {}),
        ...(uint(o["endCharacter"]) ? { endCharacter: o["endCharacter"] } : {}),
        ...(text(o["kind"]) ? { kind: text(o["kind"]) as string } : {}),
      },
    ];
  });
}

export function inlayHints(raw: unknown): InlayHintAnswer[] {
  return list(raw).flatMap((h) => {
    const o = obj(h);
    const at = position(o?.["position"]);
    if (!o || !at) return [];
    const l = o["label"];
    const label =
      typeof l === "string"
        ? l
        : list(l)
            .map((p) => text(obj(p)?.["value"]) ?? "")
            .join("");
    return [
      {
        position: at,
        label,
        ...(uint(o["kind"]) ? { kind: o["kind"] } : {}),
        ...(o["paddingLeft"] === true ? { paddingLeft: true } : {}),
        ...(o["paddingRight"] === true ? { paddingRight: true } : {}),
      },
    ];
  });
}

export function textEdits(raw: unknown): TextEdit[] {
  return list(raw).flatMap((e) => {
    const o = obj(e);
    const r = range(o?.["range"]);
    const newText = text(o?.["newText"]);
    return r && newText !== undefined ? [{ range: r, newText }] : [];
  });
}

export function workspaceEdit(raw: unknown): WorkspaceEdit | undefined {
  const o = obj(raw);
  if (!o) return undefined;
  const changes: Record<string, TextEdit[]> = Object.create(null) as Record<string, TextEdit[]>;
  let unsupported = false;
  const add = (uri: string, edits: TextEdit[]) => {
    changes[uri] = [...(changes[uri] ?? []), ...edits];
  };
  const byUri = obj(o["changes"]);
  if (byUri) for (const [uri, edits] of Object.entries(byUri)) add(uri, textEdits(edits));
  for (const change of list(o["documentChanges"])) {
    const c = obj(change);
    const uri = text(obj(c?.["textDocument"])?.["uri"]);
    if (c && uri !== undefined && Array.isArray(c["edits"])) add(uri, textEdits(c["edits"]));
    else unsupported = true;
  }
  return { changes, unsupported };
}

/** What `textDocument/prepareRename` says: the symbol's range and the name to start from, either left out when the server leaves it to the host. */
export interface PrepareRename {
  range?: Range;
  placeholder?: string;
}

/** The answer to `prepareRename`: null when the server refuses (no symbol there). */
export function prepareRename(raw: unknown): PrepareRename | null {
  if (raw === null || raw === undefined) return null;
  const direct = range(raw);
  if (direct) return { range: direct };
  const o = obj(raw);
  if (!o) return null;
  if (o["defaultBehavior"] === true) return {};
  const r = range(o["range"]);
  const placeholder = text(o["placeholder"]);
  return r
    ? { range: r, ...(placeholder === undefined ? {} : { placeholder: placeholder.slice(0, 200) }) }
    : null;
}

export function codeActions(raw: unknown): CodeAction[] {
  return list(raw).flatMap((a) => {
    const o = obj(a);
    const title = text(o?.["title"]);
    // A bare `Command` (its `command` is a string) is not a code action this host can apply.
    if (!o || title === undefined || typeof o["command"] === "string") return [];
    const edit = workspaceEdit(o["edit"]);
    const hasCommand = obj(o["command"]) !== undefined;
    return [
      {
        title,
        ...(text(o["kind"]) ? { kind: text(o["kind"]) as string } : {}),
        ...(o["isPreferred"] === true ? { isPreferred: true } : {}),
        ...(edit ? { edit } : {}),
        hasCommand,
        raw: o,
        needsResolve: !edit && o["data"] !== undefined,
      },
    ];
  });
}

/** Tokens from LSP's relative encoding: `[deltaLine, deltaStart, length, type, modifiers]*`. */
export function semanticTokens(raw: unknown, legend: readonly string[]): SemanticToken[] {
  const data = list(obj(raw)?.["data"]);
  const out: SemanticToken[] = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const [dLine, dStart, length, type] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (!uint(dLine) || !uint(dStart) || !uint(length) || !uint(type)) break;
    line += dLine;
    character = dLine === 0 ? character + dStart : dStart;
    const name = legend[type];
    if (name !== undefined && length > 0) out.push({ line, character, length, type: name });
  }
  return out;
}

export interface DiagnosticAnswer {
  range: Range;
  severity?: number;
  code?: string | number;
  source?: string;
  message: string;
}

export function diagnostics(raw: unknown): DiagnosticAnswer[] {
  return list(raw).flatMap((d) => {
    const o = obj(d);
    const r = range(o?.["range"]);
    const message = text(o?.["message"]);
    if (!o || !r || message === undefined) return [];
    const severity = o["severity"];
    const code = o["code"];
    const source = text(o["source"]);
    return [
      {
        range: r,
        message,
        ...(typeof severity === "number" &&
        severity >= 1 &&
        severity <= 4 &&
        Number.isInteger(severity)
          ? { severity }
          : {}),
        ...(typeof code === "string" || (typeof code === "number" && Number.isInteger(code))
          ? { code }
          : {}),
        ...(source ? { source: source.slice(0, 100) } : {}),
      },
    ];
  });
}
