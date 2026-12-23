/**
 * What a language server answers, checked and reduced to the fields this host
 * reads (docs/plan.md D85). A package's server is untrusted: a reader's program
 * can make it say anything, so every answer is validated here before the session
 * hands it on, and what does not fit is dropped, not guessed. No DOM, no
 * CodeMirror.
 *
 * The schema library judges each value (D136). What this file adds is how much one that does not
 * fit takes with it: a member this host can do without only itself, a member it needs its object,
 * an entry never its list.
 */
import { own } from "../../protocol/freeze.ts";
import type { Position, Range } from "../../protocol/index.ts";
import {
  is,
  literal,
  map,
  number,
  object,
  oneOf,
  type Schema,
  string,
  tuple,
  union,
  unknown,
} from "../../protocol/schema.ts";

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
  /** What the word typed is matched with, in place of the label. */
  filterText?: string;
  /** What the server orders its items by, in place of the label. */
  sortText?: string;
  commitCharacters?: string[];
  /** What else it changes in the document, such as the import that the name needs. */
  additionalTextEdits?: TextEdit[];
  /** For `completionItem/resolve`: the server's own object. */
  raw: Record<string, unknown>;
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

/** Reads a value: what this host takes from it, or undefined when it does not fit. */
type Read<T> = (value: unknown) => T | undefined;
type Reads<T> = { readonly [K in keyof T]: Read<T[K]> };
type Members = Record<string, unknown>;

/** What `to` makes of a value that fits the schema. */
function reading<I, O>(schema: Schema<I>, to: (value: I) => O | undefined): Read<O> {
  const reader = map(schema, to);
  return (value) => {
    const result = reader.read(value);
    return result.ok ? result.value : undefined;
  };
}

const fits = <T>(schema: Schema<T>): Read<T> => reading(schema, (value) => value);

/**
 * A list's first entries, each in its place: a hole, which a structured clone keeps, is an undefined
 * entry. `array()` does not judge it, because it would walk the entries past the limit too.
 */
const entries: Read<unknown[]> = (value) =>
  Array.isArray(value) ? Array.from(value.slice(0, MAX_ITEMS)) : undefined;

/** The entries of a list that `read` takes. */
const list =
  <T>(read: Read<T>): Read<T[]> =>
  (value) =>
    entries(value)?.flatMap((entry) => {
      const taken = read(entry);
      return taken === undefined ? [] : [taken];
    });

/** The same, and no entries for what is no list. */
function each<T>(read: Read<T>): (value: unknown) => T[] {
  const taken = list(read);
  return (value) => taken(value) ?? [];
}

/** The same, for a list with at least one entry that fits. */
function some<T>(read: Read<T>): Read<T[]> {
  const taken = list(read);
  return (value) => {
    const found = taken(value);
    return found?.length ? found : undefined;
  };
}

/**
 * An object's members, each read on its own: every one of `needs`, or the object does not fit, and
 * those of `may` that fit; or what `to` makes of them and of the server's own object.
 */
function fields<N extends object, M extends object>(
  needs: Reads<N>,
  may?: Reads<M>,
): Read<N & Partial<M>>;
function fields<N extends object, M extends object, O>(
  needs: Reads<N>,
  may: Reads<M>,
  to: (taken: N & Partial<M>, value: Members) => O | undefined,
): Read<O>;
function fields(
  needs: Reads<Members>,
  may: Reads<Members> = {},
  to: (taken: Members, value: Members) => unknown = (taken) => taken,
): Read<unknown> {
  const reads = Object.entries({ ...needs, ...may });
  return reading(object({}), (value: Members) => {
    const taken: Members = {};
    for (const [name, read] of reads) {
      const member = read(value[name]);
      if (member !== undefined) taken[name] = member;
      else if (Object.hasOwn(needs, name)) return undefined;
    }
    return to(taken, value);
  });
}

const whole = number({ integer: true, minimum: 0 });
const uint = fits(whole);
const text = fits(string());
/** A text with something in it. */
const words = fits(string({ minLength: 1 }));
const yes = fits(literal(true));
/** An object, whatever its members are. */
const anObject = fits(object({}));

const position: Read<Position> = fields({ line: uint, character: uint });
export const range: Read<Range> = fields({ start: position, end: position });

const markupObject = fields(
  { value: text },
  { language: text, kind: fits(oneOf(["markdown", "plaintext"])) },
  ({ value, language, kind = "plaintext" }): Markup =>
    language === undefined
      ? { kind, value }
      : {
          kind: "markdown",
          value: `\`\`\`${language.replace(/[^\w+#.-]/g, "")}\n${value}\n\`\`\``,
        },
);

/** Markup from the forms LSP allows: a string, a `MarkupContent`, or a `MarkedString`. */
export function markup(value: unknown, fallback: Markup["kind"] = "plaintext"): Markup | undefined {
  const bare = text(value);
  return bare === undefined ? markupObject(value) : { kind: fallback, value: bare };
}

/** One entry where LSP also allows a list of them, as a list. */
const listed = (value: unknown): unknown => (Array.isArray(value) ? value : [value]);

// A bare string or marked string is Markdown, as LSP defines `MarkedString`.
const contents = some((part) => {
  const said = markup(part, "markdown");
  return said?.value === "" ? undefined : said;
});
const hoverAnswer: Read<HoverAnswer> = fields(
  { contents: (value: unknown) => contents(listed(value)) },
  { range },
);
export const hover = (raw: unknown): HoverAnswer | null => hoverAnswer(raw) ?? null;

/** The variables LSP defines. This host sets none of them. */
const VARIABLES: ReadonlySet<string> = new Set([
  "TM_SELECTED_TEXT",
  "TM_CURRENT_LINE",
  "TM_CURRENT_WORD",
  "TM_LINE_INDEX",
  "TM_LINE_NUMBER",
  "TM_FILENAME",
  "TM_FILENAME_BASE",
  "TM_DIRECTORY",
  "TM_FILEPATH",
]);

/**
 * What is not plain text in a snippet, by the grammar of LSP 3.17 ("Snippet Syntax", under
 * `textDocument/completion`). In order: an escaped character, a choice, a variable with a
 * transform, the start of a placeholder or of a variable's default, a tab stop, a variable, and the
 * end of what was started. No part can match the same text in two ways, so a long snippet is read
 * in one pass.
 */
const SNIPPET = new RegExp(
  [
    String.raw`\\(?<escaped>[$}\\])`,
    String.raw`\$\{\d+\|(?<choice>(?:\\.|[^\\,|])*)(?:,(?:\\.|[^\\,|])*)*\|\}`,
    String.raw`\$\{[A-Z_a-z]\w*/(?:\\.|[^\\/])*/(?:\\.|\$\{\d+:/\w+\}|[^\\/])*/\w*\}`,
    String.raw`(?<start>\$\{(?:\d+|[A-Z_a-z]\w*):)`,
    String.raw`\$(?:\d+|\{\d+\})`,
    String.raw`\$(?:(?<bare>[A-Z_a-z]\w*)|\{(?<braced>[A-Z_a-z]\w*)\})`,
    String.raw`(?<end>\})`,
  ].join("|"),
  "gs",
);

/**
 * The text a snippet inserts where there are no tab stops to visit: a placeholder is its text, also
 * one inside another, a choice its first text, a tab stop nothing. A variable is its default; with
 * none, one that LSP defines is empty, as it is not set, and an unknown one is its name. (LSP does
 * not say which comes first for an unknown one with a default; VS Code inserts the default.) A
 * transform inserts nothing: its expression is the server's, and an untrusted one can run forever
 * even on the empty text it would get. What the grammar does not have stays as it is written.
 */
export function snippetText(snippet: string): string {
  const parts: string[] = [];
  /** What was started and has not ended: its place in `parts`, and how it was written. */
  const open: [at: number, written: string][] = [];
  let read = 0;
  for (const found of snippet.matchAll(SNIPPET)) {
    const { escaped, choice, start, bare, braced, end } = found.groups ?? {};
    const name = bare ?? braced;
    parts.push(snippet.slice(read, found.index));
    read = found.index + found[0].length;
    if (start !== undefined) open.push([parts.length, start]);
    parts.push(
      escaped ??
        choice?.replace(/\\([$}\\,|])/g, "$1") ??
        (end !== undefined && open.pop() === undefined ? end : undefined) ??
        (name !== undefined && !VARIABLES.has(name) ? name : ""),
    );
  }
  parts.push(snippet.slice(read));
  for (const [at, written] of open) parts[at] = written;
  return parts.join("");
}

const textEdit: Read<TextEdit> = fields({ range, newText: text });
export const textEdits = each(textEdit);

const completionItem = fields(
  { label: text },
  {
    kind: uint,
    detail: words,
    documentation: markup,
    filterText: words,
    sortText: words,
    commitCharacters: some(text),
    additionalTextEdits: some(textEdit),
    insertText: text,
    insertTextFormat: fits(literal(2)),
    // `InsertReplaceEdit` has `replace` and `insert`; the replace range is what a word replaced means.
    textEdit: fields({}, { newText: text, range, replace: range }),
  },
  ({ insertText, insertTextFormat, textEdit, ...item }, raw): CompletionItem => {
    const inserted = textEdit?.newText ?? insertText ?? item.label;
    const replaced = textEdit?.range ?? textEdit?.replace;
    return {
      ...item,
      insertText: insertTextFormat ? snippetText(inserted) : inserted,
      ...(replaced ? { range: replaced } : {}),
      raw,
    };
  },
);
const completionList = fields(
  {},
  { items: list(completionItem), isIncomplete: yes },
  ({ items = [], isIncomplete = false }): CompletionAnswer => ({ items, incomplete: isIncomplete }),
);
export const completion = (raw: unknown): CompletionAnswer =>
  completionList(Array.isArray(raw) ? { items: raw } : raw) ?? { items: [], incomplete: false };

/** `item` with what the server's answer to `completionItem/resolve` may add: LSP lets it change nothing else. */
export function resolvedCompletion(item: CompletionItem, raw: unknown): CompletionItem {
  const { documentation, additionalTextEdits } = completionItem(raw) ?? {};
  return {
    ...item,
    ...(documentation ? { documentation } : {}),
    ...(additionalTextEdits ? { additionalTextEdits } : {}),
  };
}

const parameter = fields(
  { label: fits(union([string(), tuple([whole, whole])])) },
  { documentation: markup },
  ({ label, ...rest }): SignatureAnswer["signatures"][number]["parameters"][number] => ({
    label: typeof label === "string" ? label : [...label],
    ...rest,
  }),
);
const signature = fields(
  { label: text, parameters: each(parameter) },
  { documentation: markup, activeParameter: uint },
);
const signatureAnswer = fields(
  { signatures: some(signature) },
  { activeSignature: uint, activeParameter: uint },
  ({ signatures, activeSignature = 0, activeParameter = 0 }): SignatureAnswer => ({
    signatures,
    activeSignature: Math.min(activeSignature, signatures.length - 1),
    activeParameter,
  }),
);
export const signatureHelp = (raw: unknown): SignatureAnswer | null => signatureAnswer(raw) ?? null;

const location = fields(
  {},
  { uri: text, targetUri: text, range, targetSelectionRange: range, targetRange: range },
  (l): Location | undefined => {
    const uri = l.uri ?? l.targetUri;
    const at = l.range ?? l.targetSelectionRange ?? l.targetRange;
    return uri !== undefined && at ? { uri, range: at } : undefined;
  },
);
const locationList = each(location);
/** `Location`, `Location[]` or `LocationLink[]` as locations. */
export const locations = (raw: unknown): Location[] => locationList(listed(raw));

const serverFile = fields({ text });
/** The text of a file of the server's own (`workspace/textDocumentContent`). */
export const fileText = (raw: unknown): string | null => serverFile(raw)?.text ?? null;

export const highlights = each(
  fields(
    { range },
    { kind: uint },
    ({ range, kind }): Highlight => ({
      range,
      kind: kind === 2 ? "read" : kind === 3 ? "write" : "text",
    }),
  ),
);

export const foldingRanges = each<FoldingRange>(
  fields(
    { startLine: uint, endLine: uint },
    { startCharacter: uint, endCharacter: uint, kind: words },
    (folded) => (folded.endLine < folded.startLine ? undefined : folded),
  ),
);

const labelParts = each(fields({ value: text }, {}, (part) => part.value));
export const inlayHints = each<InlayHintAnswer>(
  fields(
    { position, label: (value: unknown) => text(value) ?? labelParts(value).join("") },
    { kind: uint, paddingLeft: yes, paddingRight: yes },
  ),
);

const documentEdit = fields({ textDocument: fields({ uri: text }), edits: list(textEdit) });
export const workspaceEdit = fields(
  {},
  {
    changes: anObject,
    // Null for one that is no text edit of a document, such as a file to create.
    documentChanges: list((change) => documentEdit(change) ?? null),
  },
  (edit): WorkspaceEdit => {
    // A URI such as `__proto__` is a key like any other.
    const changes = own<Record<string, TextEdit[]>>({});
    let unsupported = false;
    const add = (uri: string, edits: TextEdit[]) => {
      changes[uri] = [...(changes[uri] ?? []), ...edits];
    };
    for (const [uri, edits] of Object.entries(edit.changes ?? {})) add(uri, textEdits(edits));
    for (const change of edit.documentChanges ?? [])
      if (change) add(change.textDocument.uri, change.edits);
      else unsupported = true;
    return { changes, unsupported };
  },
);

/** What `textDocument/prepareRename` says: the symbol's range and the name to start from, either left out when the server leaves it to the host. */
export interface PrepareRename {
  range?: Range;
  placeholder?: string;
}

const renameAnswer = fields(
  {},
  { range, placeholder: (value: unknown) => text(value)?.slice(0, 200), defaultBehavior: yes },
  ({ defaultBehavior, ...answer }): PrepareRename | undefined =>
    defaultBehavior ? {} : answer.range && answer,
);
/** The answer to `prepareRename`: null when the server refuses (no symbol there). */
export function prepareRename(raw: unknown): PrepareRename | null {
  const direct = range(raw);
  return (direct ? { range: direct } : renameAnswer(raw)) ?? null;
}

export const codeActions = each(
  fields(
    { title: text },
    {
      kind: words,
      isPreferred: yes,
      edit: workspaceEdit,
      command: fits(union([string(), object({})])),
    },
    ({ command, ...action }, raw): CodeAction | undefined =>
      // A bare `Command` (its `command` is a string) is not a code action this host can apply.
      typeof command === "string"
        ? undefined
        : {
            ...action,
            hasCommand: command !== undefined,
            raw,
            needsResolve: !action.edit && raw["data"] !== undefined,
          },
  ),
);

const tokenData = fields({ data: entries });
/** A token in LSP's relative encoding: `deltaLine, deltaStart, length, type, modifiers`. */
const encodedToken = tuple([whole, whole, whole, whole, unknown()]);

/** Tokens from LSP's relative encoding, up to the first that does not fit: each counts from the one before it. */
export function semanticTokens(raw: unknown, legend: readonly string[]): SemanticToken[] {
  const { data } = tokenData(raw) ?? { data: [] };
  const out: SemanticToken[] = [];
  let line = 0;
  let character = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    const token: unknown = data.slice(i, i + 5);
    if (!is(encodedToken, token)) break;
    const [dLine, dStart, length, type] = token;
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
  /** The page that describes the code: an `http(s)` URL. */
  codeDescription?: { href: string };
  source?: string;
  message: string;
}

const webUrl = (value: unknown) => {
  const url = text(value);
  return url !== undefined && /^https?:/i.test(url) && URL.canParse(url) ? url : undefined;
};

export const diagnostics = each<DiagnosticAnswer>(
  fields(
    { range, message: text },
    {
      severity: fits(number({ integer: true, minimum: 1, maximum: 4 })),
      code: fits(union([string(), number({ integer: true })])),
      codeDescription: fields({ href: webUrl }),
      source: (value: unknown) => words(value)?.slice(0, 100),
    },
  ),
);
