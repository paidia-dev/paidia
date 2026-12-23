// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Every method between the page and a package's workers, one row each (docs/protocol.md §4, §5.2):
 * who sends it, whether it is a request, the worker it concerns, the admission and the feature it
 * needs, what its sender is held to, and the schemas of what it carries. The kernel's peer sends
 * and serves by the rows (`kernel/peer.ts`), and a page's connection takes them (`Calls`,
 * `kernel/connection.ts`).
 *
 * - A row is known by identity: one of the same shape made elsewhere is not a row of the table.
 * - A schema is a real one, which refuses something. An answer that the module asking for it checks
 *   has the result `deferred`; the parameters of a method never do.
 * - The table and its rows are frozen with the schemas they hold; every schema is frozen as it is
 *   made (`make()` in `schema.ts`).
 *
 * The schemas written here are LSP's: the members this host sends or reads. Other members pass.
 */
import { canvasEventsParams, canvasParams, canvasResult, canvasStateParams } from "./canvas.ts";
import { freeze, own } from "./freeze.ts";
import { MAX_MESSAGE_LENGTH, requestId } from "./jsonrpc.ts";
import {
  actionParams,
  checkItem,
  documentContextParams,
  MAX_INPUT_TEXT_LENGTH,
  type Item,
  initializeParams,
  inputParams,
  inputResult,
  item,
  itemsParams,
  position,
  produceParams,
  produceResult,
  range,
  releaseParams,
  resetParams,
} from "./outputs.ts";
import type { Role } from "./roles.ts";
import {
  checkingParams,
  inspectParams,
  inspectResult,
  stepParams,
  stepResult,
  viewRangeParams,
} from "./steps.ts";
import {
  array,
  boolean,
  type Infer,
  literal,
  make,
  number,
  object,
  type Optional,
  optional,
  type Reader,
  record,
  type Result,
  type Schema,
  string,
  union,
  unknown,
} from "./schema.ts";

/** What a method the page asks for needs from admission (docs/plan.md D105, D115): nothing, a check or a run. */
export type Admits = "none" | "check" | "run";

/** What the kernel holds the other side to; the sizes of a message are in its schemas. */
export interface Limits {
  /**
   * A worker's notification: the most handed on in a second. Past it, the newest is kept for the
   * next second and older ones go, unless the row has `heldBytes`.
   */
  readonly perSecond?: number;
  /**
   * A worker's notification past `perSecond` that must not be lost: up to this many bytes of JSON
   * wait, and go together in the next second, or before the answer of the request they belong to
   * (their lists of `entries` joined). Past it, that request ends as past `runLength`.
   */
  readonly heldBytes?: number;
  /**
   * A run: the most items it may print in all, the most lines that may end in their texts, and the
   * most characters of JSON their messages may have together, its answer among them. Past any, it
   * fails (`output-too-long`) with its output cut there, and its worker has a second to end it.
   */
  readonly runItems?: number;
  readonly runLines?: number;
  readonly runLength?: number;
  /** A request to a worker: how long it may take, in ms, unless the call says. */
  readonly timeoutMs?: number;
  /** A worker's request: the most that wait for an answer at once, for each request they belong to. */
  readonly pending?: number;
  /**
   * A worker's request: while it waits for its answer, the clock of the request it belongs to
   * stands still, for at most this many ms. Then that clock runs on.
   */
  readonly holdMs?: number;
  /** A worker's request: the longest answer, as JSON, in bytes of UTF-8. */
  readonly answerBytes?: number;
}

/** A row of the table. `P` is what it carries, `R` what a request of it is answered with. */
export interface Method<P = unknown, R = unknown> {
  readonly name: string;
  /** Who sends it: the page, or a worker. */
  readonly from: "host" | "worker";
  readonly kind: "request" | "notification";
  /** The role whose worker takes or sends it (docs/plan.md D113); `every`: all of them. */
  readonly role: Role | "every";
  /** A host's method: `kernel` if only the kernel's own code sends it. Absent: the page may ask for it. */
  readonly sender?: "kernel" | "page";
  /** The admission a method the page asks for needs. `none`: it carries no document's text and runs none. */
  readonly admits?: Admits;
  /** The negotiated feature without which it is never sent, and the side that names it (docs/plan.md D84). */
  readonly feature?: { readonly side: "host" | "worker"; readonly name: string };
  /**
   * A method that is valid only while a request of one of these runs on the connection: its
   * `request` parameter is that request's id. The page's own goes to the worker that runs it, and
   * nowhere once that is over.
   */
  readonly during?: readonly string[];
  /**
   * A worker's request whose answer goes with an object that no message holds: only a connection
   * that hands one over serves it (`Connection.canvas` of the kernel).
   */
  readonly hands?: true;
  /**
   * What a method that admits nothing does while no worker of its role runs, for it starts none.
   * `skip`: nothing, and a call resolves with `null`. `fail`: the call rejects.
   */
  readonly idle?: "skip" | "fail";
  /**
   * The URI of the document the message is about, from its checked parameters; absent if it is
   * about none.
   * The page's call must name the connection's own document, and a worker's message goes to the
   * connection of that document.
   */
  document?(params: NoInfer<P>): string;
  /**
   * In place of `document`: the `uri` of its parameters is a file of the server's own, such as a
   * library's. Its schema refuses the URI of a document.
   */
  readonly serverFile?: true;
  readonly limits?: Limits;
  readonly params: Schema<P>;
  /** A request's answer: its schema, or `deferred`. */
  readonly result?: Schema<R>;
  /**
   * Lists in what the worker says (its parameters, or its answer) that are judged entry by entry:
   * one that fails its schema here is dropped and reported, and the rest stay. A bad entry of any
   * other list refuses the message.
   */
  readonly entries?: { readonly [list: string]: Schema<unknown> };
}

/** A request the page asks for; `A` is the admission it needs. */
export interface PageRequest<P, R, A extends Admits = Admits> extends Method<P, R> {
  readonly from: "host";
  readonly kind: "request";
  readonly sender?: "page";
  readonly admits: A;
  readonly result: Schema<R>;
  readonly during?: never;
}

/** A notification the page asks for. Nothing with it says who asks and why, so it needs no admission. */
export interface PageNotification<P> extends Method<P> {
  readonly from: "host";
  readonly kind: "notification";
  readonly sender?: "page";
  readonly admits: "none";
  readonly idle: "skip";
  readonly result?: never;
}

/** A method only the kernel's own code sends. */
export interface KernelMethod<P, R> extends Method<P, R> {
  readonly from: "host";
  readonly sender: "kernel";
  readonly admits?: never;
  readonly idle?: never;
  readonly during?: never;
}

/** A method a worker sends and the page serves. */
export interface WorkerMethod<P, R> extends Method<P, R> {
  readonly from: "worker";
  readonly sender?: never;
  readonly admits?: never;
  readonly idle?: never;
}

type Row =
  | (PageRequest<unknown, unknown, "check" | "run"> & { readonly idle?: never })
  | (PageRequest<unknown, unknown, "none"> & { readonly idle: "fail" })
  | (PageRequest<unknown, null, "none"> & { readonly idle: "skip" })
  | PageNotification<unknown>
  | ((KernelMethod<unknown, unknown> | WorkerMethod<unknown, unknown>) &
      (
        | { readonly kind: "request"; readonly result: Schema<unknown> }
        | { readonly kind: "notification"; readonly result?: never }
      ));

/** The parameters of a message about one document. */
type OfDocument = { readonly uri: string } | { readonly textDocument: { readonly uri: string } };

/** The names of the lists in `T`. */
type ListsOf<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends readonly unknown[] ? K : never;
}[keyof T];

/**
 * What `Row` cannot say of a row: it has no member `Method` lacks, it says which document it is
 * about, or that it is about none, if its parameters have a URI, and `entries` names lists of what the worker says.
 */
type Fits<R extends Row> = { readonly [K in Exclude<keyof R, keyof Method>]: never } & {
  readonly entries?: {
    readonly [K in keyof R["entries"]]: K extends ListsOf<
      Infer<R["from"] extends "worker" ? R["params"] : R["result"]>
    >
      ? Schema<unknown>
      : never;
  };
} & (Infer<R["params"]> extends OfDocument
    ? { readonly document: (params: Infer<R["params"]>) => string } | { readonly serverFile: true }
    : unknown);

/**
 * A row's limits, typed as numbers rather than the values written: they are the kernel's policy,
 * which a minor release may change (docs/protocol.md section 7, D159). The rest of a row, its
 * name, direction, role, admission and schemas, is its contract and keeps its type as written.
 */
const limit = <L extends Limits>(given: L): { readonly [K in keyof L]-?: number } =>
  given as unknown as { readonly [K in keyof L]-?: number };

/**
 * A row, frozen with all it holds; its type keeps each fact as written. A fact it leaves out is
 * absent whatever `Object.prototype` has: the row and the objects in it inherit nothing.
 */
export const method = <const R extends Row>(row: R & Fits<R>): Readonly<R> => {
  const { limits, feature, entries, ...facts } = own<Row>(row);
  return freeze(
    own({
      ...facts,
      ...(limits && { limits: own(limits) }),
      ...(feature && { feature: own(feature) }),
      ...(entries && { entries: own(entries) }),
    }),
  ) as unknown as Readonly<R>;
};

/**
 * An answer its row defers: the module that asked gives the schema, or the reader made from one,
 * and gets only what passed it.
 */
export interface Deferred {
  validate<T>(schema: Schema<T>): Result<T>;
  read<I, O>(reader: Reader<I, O>): Result<O>;
}

/** The `result` of a row whose answer is a `Deferred`. As a schema it refuses everything. */
export const deferred: Schema<Deferred> = make("deferred", (_, path, issues) => {
  issues.push({ path, message: "deferred: the answer is read through validate() or read()" });
  return false;
});

/** Parameters a message may leave out; `schema` judges them when they are there. */
const omissible = <T>(schema: Schema<T>): Optional<T | undefined> =>
  optional(
    make(
      schema.kind,
      (value, path, issues) => value === undefined || schema.check(value, path, issues),
      ...schema.args,
    ),
  );

/** The parameters of a method that has none. */
const none: Optional<undefined> = optional(
  make("none", (value, path, issues) => {
    if (value === undefined) return true;
    issues.push({ path, message: "expected no parameters" });
    return false;
  }),
);

/** An item whose data fits its kind; it prints as `item`. */
const checkedItem: Schema<Item> = make(
  item.kind,
  (value, path, issues) => {
    const found = checkItem(value);
    if (typeof found !== "string") return true;
    issues.push({ path, message: found });
    return false;
  },
  ...item.args,
);

const uri = string({ maxLength: 2048 });
/** The address of a file of the server's own: any URI but a document's, which has an empty authority. */
const serverFile = string({
  maxLength: 2048,
  pattern: /^(?!playground:\/\/\/)[A-Za-z][A-Za-z0-9+.-]*:/,
});
const textDocument = object({ uri });
const itsUri = (params: { readonly uri: string }) => params.uri;
const itsDocument = (params: { readonly textDocument: { readonly uri: string } }) =>
  params.textDocument.uri;
const atPosition = object({ textDocument, position });
const version = number({ integer: true });
const triggerKind = number({ integer: true, minimum: 1, maximum: 3 });
/** A list whose entries the session reads one by one; some servers write `null` for an empty one. */
const list = union([array(unknown()), literal(null)]);
const formatting = object({
  tabSize: number({ integer: true, minimum: 0 }),
  insertSpaces: boolean(),
});

// The facts a family of rows shares.
const kernel = { from: "host", role: "every", sender: "kernel" } as const;
const sync = { ...kernel, kind: "notification", document: itsDocument } as const;
// What one run may print (docs/plan.md D133): twice a message's longest, so a single print longer
// than a message still fits; more items than a worker that batches sends in minutes; and as many
// lines as every browser still draws, also at a larger text size (D181).
const run = {
  from: "host",
  kind: "request",
  role: "outputs",
  admits: "run",
  document: itsDocument,
  limits: limit({ runItems: 20_000, runLines: 2 ** 19, runLength: 2 * MAX_MESSAGE_LENGTH }),
  result: produceResult,
  entries: { items: checkedItem },
} as const;
const duringRun = {
  from: "worker",
  kind: "notification",
  role: "outputs",
  during: ["playground/produce", "playground/action"],
} as const;
const query = {
  from: "host",
  kind: "request",
  role: "lsp",
  admits: "none",
  idle: "fail",
  result: deferred,
} as const;
const ofDocument = { ...query, document: itsDocument } as const;
// A server's own request: answered at once with nothing to give (`core/lsp-session.ts`), so 16
// waiting is far past what any server sends.
const asked = {
  from: "worker",
  kind: "request",
  role: "lsp",
  limits: limit({ pending: 16 }),
} as const;

/**
 * The methods, by the name code gives them. Nothing else is sent; a worker's request for any other
 * is refused, and its notification dropped.
 */
export const METHOD = Object.freeze({
  // The lifecycle (docs/protocol.md §4.1), to every worker.
  initialize: method({
    ...kernel,
    name: "initialize",
    kind: "request",
    limits: limit({ timeoutMs: 120_000 }),
    params: initializeParams,
    // The playground's part is read by `workerFeatures`: a list that is not valid counts as none.
    result: object({ capabilities: optional(record(unknown())) }),
  }),
  initialized: method({
    ...kernel,
    name: "initialized",
    kind: "notification",
    params: object({}),
  }),
  shutdown: method({
    ...kernel,
    name: "shutdown",
    kind: "request",
    params: none,
    result: literal(null),
  }),
  exit: method({ ...kernel, name: "exit", kind: "notification", params: none }),
  /**
   * To the worker that has the request. A worker may send it too, about a request of its own: that
   * ends in the peer, which aborts the handler's `signal`.
   */
  cancelRequest: method({
    ...kernel,
    name: "$/cancelRequest",
    kind: "notification",
    params: object({ id: requestId }),
  }),

  // A document's text (§4.2), to every worker.
  didOpen: method({
    ...sync,
    name: "textDocument/didOpen",
    params: object({
      textDocument: object({ uri, languageId: string(), version, text: string() }),
    }),
  }),
  didChange: method({
    ...sync,
    name: "textDocument/didChange",
    params: object({
      textDocument: object({ uri, version }),
      contentChanges: array(object({ range: optional(range), text: string() })),
    }),
  }),
  didClose: method({ ...sync, name: "textDocument/didClose", params: object({ textDocument }) }),
  // What goes with that text, right before it (D179).
  documentContext: method({
    ...sync,
    name: "playground/documentContext",
    feature: { side: "worker", name: "documentContext" },
    params: documentContextParams,
  }),

  // Outputs (§5.2).
  produce: method({ ...run, name: "playground/produce", params: produceParams }),
  action: method({ ...run, name: "playground/action", params: actionParams }),
  reset: method({
    name: "playground/reset",
    from: "host",
    kind: "request",
    role: "outputs",
    admits: "none",
    idle: "skip",
    // Absent parameters forget every session, as an older host sends them.
    params: omissible(resetParams),
    result: literal(null),
  }),
  release: method({
    name: "playground/release",
    from: "host",
    kind: "notification",
    role: "outputs",
    admits: "none",
    idle: "skip",
    params: releaseParams,
  }),
  // A run's items: 40 times what a batching worker sends (25 a second), 5 times the largest burst
  // one sends in a run (201). None is lost: past the rate they wait, up to one message's longest
  // (`MAX_MESSAGE_LENGTH`), as much as a worker may send at once anyway.
  items: method({
    ...duringRun,
    name: "playground/items",
    limits: limit({ perSecond: 1000, heldBytes: MAX_MESSAGE_LENGTH }),
    params: itemsParams,
    entries: { items: checkedItem },
  }),
  // Any string is a step, and each starts the run's limit again (D57). `kernel/engine/runs.ts` cuts
  // it to the 200 characters the protocol allows (`progressParams`) before it hands it on.
  // Each step starts the clock as it comes (`kernel/engine/runs.ts`); the rate bounds only what
  // the page draws, and the newest step is the one it shows.
  progress: method({
    ...duringRun,
    name: "playground/progress",
    limits: limit({ perSecond: 100 }),
    params: object({ request: requestId, step: string() }),
  }),
  // The reader types while the run waits: one question at a time, and the run's clock stands
  // still for up to ten minutes. The answer is a text of at most 64 Ki characters; its JSON may
  // take 80 KiB, room for 64 KiB of UTF-8 and the escapes of its line breaks.
  input: method({
    name: "playground/input",
    from: "worker",
    kind: "request",
    role: "outputs",
    during: ["playground/produce"],
    feature: { side: "host", name: "input" },
    limits: limit({ pending: 1, holdMs: 600_000, answerBytes: MAX_INPUT_TEXT_LENGTH + 16_384 }),
    params: inputParams,
    result: inputResult,
  }),
  // A program's canvas (§5.2.2, D203): one for a run. The run's clock stands still until something
  // shows the output, as it does for the reader's line: the program waits, and computes nothing.
  canvas: method({
    name: "playground/canvas",
    from: "worker",
    kind: "request",
    role: "outputs",
    during: ["playground/produce"],
    feature: { side: "host", name: "canvas" },
    hands: true,
    limits: limit({ pending: 1, holdMs: 600_000 }),
    params: canvasParams,
    result: canvasResult,
  }),
  // Each says all: the newest is kept. A worker need say it a few times a second.
  canvasState: method({
    name: "playground/canvasState",
    from: "worker",
    kind: "notification",
    role: "outputs",
    during: ["playground/produce"],
    feature: { side: "host", name: "canvas" },
    limits: limit({ perSecond: 10 }),
    params: canvasStateParams,
  }),
  canvasEvents: method({
    name: "playground/canvasEvents",
    from: "host",
    kind: "notification",
    role: "outputs",
    during: ["playground/produce"],
    admits: "none",
    idle: "skip",
    feature: { side: "host", name: "canvas" },
    params: canvasEventsParams,
  }),

  // Stepping, checking, the lines in view and a tag's detail (§5.2.1, D95), each negotiated.
  // A step checks the document up to a place: a foreign one only after the reader's press.
  step: method({
    name: "playground/step",
    from: "host",
    kind: "request",
    role: "outputs",
    admits: "check",
    document: itsDocument,
    feature: { side: "worker", name: "steps" },
    limits: limit({ timeoutMs: 30_000 }),
    params: stepParams,
    result: stepResult,
  }),
  // A tag's detail carries no text and runs nothing; the reader waits for it, so five seconds.
  inspect: method({
    name: "playground/inspect",
    from: "host",
    kind: "request",
    role: "outputs",
    admits: "none",
    idle: "fail",
    document: itsDocument,
    feature: { side: "worker", name: "inspect" },
    limits: limit({ timeoutMs: 5000 }),
    params: inspectParams,
    result: inspectResult,
  }),
  viewRange: method({
    name: "playground/viewRange",
    from: "host",
    kind: "notification",
    role: "outputs",
    admits: "none",
    idle: "skip",
    document: itsDocument,
    feature: { side: "worker", name: "viewRange" },
    params: viewRangeParams,
  }),
  // Each set replaces the last: the newest is kept, so the last word (all checked) arrives. A
  // gutter bar needs no more than a screen's refresh.
  checking: method({
    name: "playground/checking",
    from: "worker",
    kind: "notification",
    role: "outputs",
    document: itsDocument,
    feature: { side: "host", name: "checking" },
    limits: limit({ perSecond: 30 }),
    params: checkingParams,
  }),

  // What the editor asks of a language server (§4.1.1): questions about a document. None carries
  // its text, and none makes a worker run it.
  hover: method({ ...ofDocument, name: "textDocument/hover", params: atPosition }),
  completion: method({
    ...ofDocument,
    name: "textDocument/completion",
    params: object({
      textDocument,
      position,
      context: optional(object({ triggerKind, triggerCharacter: optional(string()) })),
    }),
  }),
  // The server's own item, sent back.
  completionResolve: method({
    ...query,
    name: "completionItem/resolve",
    params: object({ label: string() }),
  }),
  signatureHelp: method({
    ...ofDocument,
    name: "textDocument/signatureHelp",
    params: object({
      textDocument,
      position,
      context: optional(
        object({ triggerKind, triggerCharacter: optional(string()), isRetrigger: boolean() }),
      ),
    }),
  }),
  definition: method({ ...ofDocument, name: "textDocument/definition", params: atPosition }),
  declaration: method({ ...ofDocument, name: "textDocument/declaration", params: atPosition }),
  typeDefinition: method({
    ...ofDocument,
    name: "textDocument/typeDefinition",
    params: atPosition,
  }),
  implementation: method({
    ...ofDocument,
    name: "textDocument/implementation",
    params: atPosition,
  }),
  references: method({
    ...ofDocument,
    name: "textDocument/references",
    params: object({ textDocument, position, context: object({ includeDeclaration: boolean() }) }),
  }),
  documentHighlight: method({
    ...ofDocument,
    name: "textDocument/documentHighlight",
    params: atPosition,
  }),
  foldingRange: method({
    ...ofDocument,
    name: "textDocument/foldingRange",
    params: object({ textDocument }),
  }),
  inlayHint: method({
    ...ofDocument,
    name: "textDocument/inlayHint",
    params: object({ textDocument, range }),
  }),
  semanticTokens: method({
    ...ofDocument,
    name: "textDocument/semanticTokens/full",
    params: object({ textDocument }),
  }),
  codeAction: method({
    ...ofDocument,
    name: "textDocument/codeAction",
    params: object({
      textDocument,
      range,
      context: object({
        // The server's own diagnostics, sent back.
        diagnostics: array(object({ range, message: string() })),
        only: optional(array(string())),
      }),
    }),
  }),
  // The server's own action, sent back.
  codeActionResolve: method({
    ...query,
    name: "codeAction/resolve",
    params: object({ title: string() }),
  }),
  formatting: method({
    ...ofDocument,
    name: "textDocument/formatting",
    params: object({ textDocument, options: formatting }),
  }),
  rangeFormatting: method({
    ...ofDocument,
    name: "textDocument/rangeFormatting",
    params: object({ textDocument, range, options: formatting }),
  }),
  // The text of a file of the server's own, such as a library's: never of a document of the page.
  textDocumentContent: method({
    ...query,
    name: "workspace/textDocumentContent",
    serverFile: true,
    params: object({ uri: serverFile }),
  }),
  prepareRename: method({ ...ofDocument, name: "textDocument/prepareRename", params: atPosition }),
  rename: method({
    ...ofDocument,
    name: "textDocument/rename",
    params: object({ textDocument, position, newName: string() }),
  }),

  // What a language server sends by itself.
  // Of one document: the newest set is kept, so only sets a later one replaces are dropped. A
  // reader types about 10 changes a second.
  diagnostics: method({
    name: "textDocument/publishDiagnostics",
    from: "worker",
    kind: "notification",
    role: "lsp",
    document: itsUri,
    limits: limit({ perSecond: 30 }),
    params: object({
      uri: string(),
      version: optional(union([number(), literal(null)])),
      diagnostics: list,
    }),
  }),
  createProgress: method({
    ...asked,
    name: "window/workDoneProgress/create",
    params: object({ token: union([number({ integer: true }), string()]) }),
    result: literal(null),
  }),
  registerCapability: method({
    ...asked,
    name: "client/registerCapability",
    params: object({ registrations: array(unknown()) }),
    result: literal(null),
  }),
  // `unregisterations` is LSP's own spelling.
  unregisterCapability: method({
    ...asked,
    name: "client/unregisterCapability",
    params: object({ unregisterations: array(unknown()) }),
    result: literal(null),
  }),
  showMessageRequest: method({
    ...asked,
    name: "window/showMessageRequest",
    params: object({ type: number({ integer: true }), message: string(), actions: optional(list) }),
    result: union([literal(null), object({ title: string() })]),
  }),
  workspaceFolders: method({
    ...asked,
    name: "workspace/workspaceFolders",
    params: omissible(union([literal(null), object({})])),
    result: union([literal(null), array(object({ uri: string(), name: string() }))]),
  }),
  // A `null` per item: 65536 bytes are 13,000 items.
  configuration: method({
    ...asked,
    name: "workspace/configuration",
    limits: limit({ pending: 16, answerBytes: 65_536 }),
    params: object({ items: array(unknown()) }),
    result: array(unknown()),
  }),
  // An edit changes what the reader sees: few at once, and an answer of a line.
  applyEdit: method({
    ...asked,
    name: "workspace/applyEdit",
    limits: limit({ pending: 4, answerBytes: 1024 }),
    params: object({
      edit: object({
        changes: optional(union([record(unknown()), literal(null)])),
        documentChanges: optional(list),
      }),
    }),
    result: object({ applied: boolean(), failureReason: optional(string()) }),
  }),
});

/**
 * A table of rows as the published packages type it (`published.ts`, D159). A request that runs the
 * document keeps `admits: "run"`, so a call that may not run one is refused by the compiler; any
 * other request's `admits` is `"none" | "check"`, a choice a minor release may move
 * (docs/protocol.md section 7). A notification's `none` stays: it carries no reason to admit.
 */
export type Published<T> = {
  readonly [N in keyof T]: {
    readonly [K in keyof T[N]]: K extends "admits"
      ? T[N][K] extends "run"
        ? "run"
        : T[N] extends { readonly kind: "notification" }
          ? T[N][K]
          : "none" | "check"
      : T[N][K];
  };
};

/** The names of the `playground/*` methods. */
export const METHODS = Object.freeze({
  produce: METHOD.produce.name,
  items: METHOD.items.name,
  progress: METHOD.progress.name,
  input: METHOD.input.name,
  canvas: METHOD.canvas.name,
  canvasState: METHOD.canvasState.name,
  canvasEvents: METHOD.canvasEvents.name,
  action: METHOD.action.name,
  release: METHOD.release.name,
  reset: METHOD.reset.name,
  step: METHOD.step.name,
  inspect: METHOD.inspect.name,
  viewRange: METHOD.viewRange.name,
  documentContext: METHOD.documentContext.name,
  checking: METHOD.checking.name,
});
