// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a language server answers to the page's questions (docs/protocol.md §4.1.1, docs/plan.md D215): one
 * row for each method whose answer the wire table defers (`deferred`, `methods.ts`), under the same name.
 *
 * - `answer` is the schema of the answer: the members the page reads, in every form LSP 3.18 allows
 *   for them, and those it hands back (`data`). Other members pass.
 * - `offers` are the capabilities that a server has once it handles the method, as `initialize` states them.
 * - `needs` is the path of the capability that the method cannot do without and no handler implies.
 * - `follows` is the question that the method goes on from: the page asks it only of a server that
 *   answers that one.
 * - `asks` is there where a server gets back a whole object of its own, of which the wire table checks
 *   one member.
 *
 * The worker library (`packages/worker`) types and checks a server's handlers by it. The page does not
 * import it: it takes what fits of an answer, and drops the rest (`core/queries/shape.ts`).
 */
import { freeze } from "./freeze.ts";
import type { METHOD } from "./published.ts";
import { position, range } from "./outputs.ts";
import {
  array,
  boolean,
  type Infer,
  literal,
  number,
  object,
  oneOf,
  optional,
  record,
  type Schema,
  string,
  tuple,
  union,
  unknown,
} from "./schema.ts";

const uint = number({ integer: true, minimum: 0 });
const kindUpTo = (maximum: number) => number({ integer: true, minimum: 1, maximum });
const nothing = literal(null);
const text = string();

const markup = object({ kind: oneOf(["markdown", "plaintext"]), value: text });
const documentation = optional(union([text, markup]));
/** LSP's older form: Markdown, or code in a language. */
const marked = union([text, object({ language: text, value: text })]);

const textEdit = object({ range, newText: text });
const edits = array(textEdit);
const workspaceEdit = object({
  changes: optional(record(edits)),
  documentChanges: optional(
    array(
      union([
        object({
          textDocument: object({ uri: text, version: optional(union([uint, nothing])) }),
          edits,
        }),
        // A file to create, rename or delete: the page applies no edit that has one.
        object({ kind: oneOf(["create", "rename", "delete"]) }),
      ]),
    ),
  ),
});

/** A completion item: the label, and optionally what inserting it edits. */
export const completionItem = object({
  label: text,
  /** LSP's `CompletionItemKind`. */
  kind: optional(kindUpTo(25)),
  detail: optional(text),
  documentation,
  /** What the word typed is matched with, in place of the label. */
  filterText: optional(text),
  /** What the items are ordered by, in place of the label. */
  sortText: optional(text),
  /** What goes in, in place of the label. */
  insertText: optional(text),
  /**
   * 2: the text is a snippet (docs/protocol.md §4.1.1). `f($1, ${2:x})` puts in `f(, x)` with the cursor
   * between the brackets, and Tab goes on to `x`. A `$`, `}` or `\` that is text has a `\` before it.
   */
  insertTextFormat: optional(union([literal(1), literal(2)])),
  /** 1: the further lines go in as they are. By default the editor indents them as the first one's. */
  insertTextMode: optional(union([literal(1), literal(2)])),
  /** What goes in, and the range it replaces: this one in place of `insertText`. */
  textEdit: optional(union([textEdit, object({ newText: text, insert: range, replace: range })])),
  /** What else changes in the document, such as the import that the name needs. */
  additionalTextEdits: optional(edits),
  /** The server's own, which `completionItem/resolve` hands back. */
  data: optional(unknown()),
});
export type CompletionItem = Infer<typeof completionItem>;

const command = object({ title: text, command: text });
const codeAction = object({
  title: text,
  kind: optional(text),
  isPreferred: optional(boolean()),
  edit: optional(workspaceEdit),
  /** The page runs no command, and offers no action that has only one. */
  command: optional(command),
  /** The server's own, which `codeAction/resolve` hands back. */
  data: optional(unknown()),
});

const location = object({ uri: text, range });
const locationLink = object({
  originSelectionRange: optional(range),
  targetUri: text,
  targetRange: range,
  targetSelectionRange: range,
});
/** Where a name is defined: one place, or several. */
const places = union([nothing, location, array(union([location, locationLink]))]);

const signature = object({
  label: text,
  documentation,
  parameters: optional(array(object({ label: union([text, tuple([uint, uint])]), documentation }))),
  activeParameter: optional(union([uint, nothing])),
});

/** A row of the table. */
export interface Query {
  readonly answer: Schema<unknown>;
  readonly offers: { readonly [capability: string]: unknown };
  readonly needs?: string;
  readonly follows?: keyof typeof METHOD;
  readonly asks?: Schema<unknown>;
}

/** The questions, by the names of their rows in `METHOD`. */
export const QUERIES = freeze({
  hover: {
    offers: { hoverProvider: true },
    answer: union([
      nothing,
      object({ contents: union([markup, marked, array(marked)]), range: optional(range) }),
    ]),
  },
  completion: {
    offers: { completionProvider: {} },
    answer: union([
      nothing,
      array(completionItem),
      object({ items: array(completionItem), isIncomplete: optional(boolean()) }),
    ]),
  },
  completionResolve: {
    offers: { completionProvider: { resolveProvider: true } },
    follows: "completion",
    asks: completionItem,
    answer: completionItem,
  },
  signatureHelp: {
    offers: { signatureHelpProvider: {} },
    answer: union([
      nothing,
      object({
        signatures: array(signature),
        activeSignature: optional(uint),
        activeParameter: optional(union([uint, nothing])),
      }),
    ]),
  },
  definition: { offers: { definitionProvider: true }, answer: places },
  declaration: { offers: { declarationProvider: true }, answer: places },
  typeDefinition: { offers: { typeDefinitionProvider: true }, answer: places },
  implementation: { offers: { implementationProvider: true }, answer: places },
  references: { offers: { referencesProvider: true }, answer: union([nothing, array(location)]) },
  documentHighlight: {
    offers: { documentHighlightProvider: true },
    answer: union([nothing, array(object({ range, kind: optional(kindUpTo(3)) }))]),
  },
  foldingRange: {
    offers: { foldingRangeProvider: true },
    answer: union([
      nothing,
      array(
        object({
          startLine: uint,
          endLine: uint,
          startCharacter: optional(uint),
          endCharacter: optional(uint),
          kind: optional(text),
        }),
      ),
    ]),
  },
  inlayHint: {
    offers: { inlayHintProvider: true },
    answer: union([
      nothing,
      array(
        object({
          position,
          label: union([text, array(object({ value: text }))]),
          kind: optional(kindUpTo(2)),
          paddingLeft: optional(boolean()),
          paddingRight: optional(boolean()),
        }),
      ),
    ]),
  },
  semanticTokens: {
    offers: { semanticTokensProvider: { full: true } },
    needs: "semanticTokensProvider.legend",
    answer: union([nothing, object({ data: array(uint) })]),
  },
  codeAction: {
    offers: { codeActionProvider: true },
    answer: union([nothing, array(union([command, codeAction]))]),
  },
  codeActionResolve: {
    offers: { codeActionProvider: { resolveProvider: true } },
    follows: "codeAction",
    asks: codeAction,
    answer: codeAction,
  },
  formatting: {
    offers: { documentFormattingProvider: true },
    answer: union([nothing, edits]),
  },
  rangeFormatting: {
    offers: { documentRangeFormattingProvider: true },
    answer: union([nothing, edits]),
  },
  textDocumentContent: {
    offers: { workspace: { textDocumentContent: {} } },
    needs: "workspace.textDocumentContent.schemes",
    answer: union([nothing, object({ text })]),
  },
  prepareRename: {
    offers: { renameProvider: { prepareProvider: true } },
    follows: "rename",
    answer: union([
      nothing,
      range,
      object({ range, placeholder: optional(text) }),
      object({ defaultBehavior: boolean() }),
    ]),
  },
  rename: { offers: { renameProvider: true }, answer: union([nothing, workspaceEdit]) },
} as const satisfies { readonly [K in keyof typeof METHOD]?: Query });

/** What the handler of a question is told: its parameters, or the server's own object that comes back. */
export type Asked<K extends keyof typeof QUERIES> = (typeof QUERIES)[K] extends {
  readonly asks: infer S;
}
  ? Infer<S>
  : Infer<(typeof METHOD)[K]["params"]>;

/** What it answers. Where `null` is an answer, so is nothing at all. */
export type Answered<K extends keyof typeof QUERIES> =
  | Infer<(typeof QUERIES)[K]["answer"]>
  | (null extends Infer<(typeof QUERIES)[K]["answer"]> ? undefined : never);
