// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A language package's worker, written in TypeScript: the JSON-RPC loop,
 * the open documents, cancellation and streaming, so that a server is its
 * handlers and nothing else (docs/protocol.md §3.1, §4, §5). A worker in
 * another language does the same by hand; the templates show how.
 *
 *   import { serve } from "@paidia/worker"; // packages/worker in this repository
 *   serve({
 *     name: "toy",
 *     diagnose: (doc) => [...],
 *     produce: { run: async ({ document, print }) => { print("stdout", "…\n"); return "ok" as const; } },
 *   });
 */
import type {
  CompletionItem,
  Diagnostic,
  ServerDiagnostic,
  InspectResult,
  Item,
  Position,
  Range,
  StepParams,
  Trigger,
} from "../protocol/public.ts";
import {
  applyChanges,
  CHECKER_FAILED,
  type DocumentContext,
  diagnostic,
  encodeFrame,
  ErrorCodes,
  FrameDecoder,
  failure,
  featureList,
  formatIssues,
  hostKinds,
  hostNegotiation,
  type Id,
  type Infer,
  isNotification,
  isRequest,
  isResponse,
  linesIn,
  MAX_CHECKING_RANGES,
  MAX_FEATURES,
  MAX_INPUT_PROMPT_LENGTH,
  MAX_MESSAGE_LENGTH,
  METHOD,
  type Method,
  NO_CONTEXT,
  notification,
  PROTOCOL_VERSION,
  parseMessage,
  type ResponseMessage,
  type Schema,
  request,
  success,
  validate,
} from "../protocol/index.ts";
import { member } from "../protocol/freeze.ts";
import type { METHOD as PUBLISHED } from "../protocol/public.ts";
import { QUERIES, type Query } from "../protocol/queries.ts";
import { array } from "../protocol/schema.ts";
import type { World } from "../protocol/world.ts";
import { cutAt, type Left, pieces, within } from "./bound.ts";
import { type Canvas, type CanvasOptions, canvasOf } from "./canvas.ts";
import { fileItem } from "./file.ts";
import { printer, type Stream } from "./print.ts";

/** The open document, as `TextDocument` of `vscode-languageserver-textdocument` names it. */
export interface TextDocument {
  uri: string;
  languageId: string;
  version: number;
  text: string;
  /** The files beside the reader's code (D179), each its path, relative, and its text. */
  files: { name: string; text: string }[];
  /** The line, from 0, where the reader's code starts, after a hidden setup and prelude. */
  firstLine: number;
  /** The offset where the reader's code starts, in UTF-16 units. */
  codeStart: number;
  /** The offset where it ends: what follows is hidden text. */
  codeEnd: number;
  /**
   * What the outputs are set to now, by the output's id: what `ctx.options` and `ctx.args` of a run would be. When one
   * changes, the document is checked again. For a package that says `readsSettings` in its manifest, on a page that
   * tells it; on a remote and on a page before 1.2 there is none, so take the defaults then.
   */
  settings?: DocumentContext["settings"];
}

export type { Canvas, CanvasOptions, CompletionItem, Diagnostic, Position, ServerDiagnostic };
export type { World };
export { type SoundOptions, soundItem, wavFile } from "./sound.ts";
export { stateChanges } from "./state.ts";
export { type TraceOptions, type TraceStep, traceItem } from "./trace.ts";

declare global {
  /**
   * What the frame gives a package's worker (docs/protocol.md §3.1), as `self.playground`. A program that a
   * remote starts by itself, on `stdioEndpoint()`, has none.
   */
  var playground: World;
}

/** The world, where there is one. */
const world = (): World | undefined => globalThis.playground;

/** What the host said at `initialize` (D84). */
export interface HostInfo {
  /** The features the host named: a worker asks for nothing it did not. */
  features: readonly string[];
  /**
   * The item kinds the host renders (`initialize`'s `kinds`, docs/protocol.md §4.1). An item of
   * another kind shows its `text` (§5.3); one without a text, send only when the host lists its kind
   * or your package has a renderer for it. None when the host's list was not valid.
   */
  kinds: readonly string[];
  /** The language the page shows its interface in (LSP's `initialize.locale`), if it gave one. */
  locale?: string;
}

export interface ProduceContext {
  /**
   * What the run evaluates: `text` is always the text to run, with where the reader's code is in it and
   * the files beside it. It is the open document, or, where the host sent another text with the run,
   * that one: in a session what the session has not run yet (D98).
   */
  document: TextDocument;
  trigger: Trigger;
  range?: Range;
  /** The tests a page wrote for its exercise (D193), if it has any. */
  tests?: string;
  /**
   * The hidden text after the code (D152), for a run that evaluates it apart: the end of
   * `document.text`, from `document.codeEnd`, without the line breaks around it. The manifest's
   * `terminator` is its first line, if there is one. Absent without such a text.
   */
  after?: string;
  /** The page's parameters for this run, if it gave any (D52). */
  args?: unknown;
  /**
   * The reader's input text, for an output that `takes` `stdin` (D84); absent
   * if the host sent none. Where it holds text it is the program's whole input:
   * `input` gives it too, and asks nobody.
   */
  stdin?: string;
  /** The program's arguments, for an output that `takes` `argv` (D84). */
  argv?: string[];
  /**
   * The reader's choices: one value for each of the output's options (D84). Empty for an output
   * without options.
   */
  options: Record<string, string>;
  /**
   * The environment this run belongs to (D98), for an output that declares `session`: keep one
   * environment per name (a `Map`), and a run with the same name sees what earlier runs left;
   * absent, the run is fresh. The name is opaque: the host gives foreign code a name of its own.
   * Gone with a restart.
   */
  session?: string;
  /** What the host named at `initialize`. */
  host: HostInfo;
  /**
   * Stream items now, as `playground/items`. Each item is checked as the host checks it, and a text
   * or ANSI item too long for one message (`MAX_MESSAGE_LENGTH`) is sent in pieces, cut between code
   * points, outside escape sequences, each ANSI piece in the style of its cut. An item that does not
   * fit, or is too long and cannot be cut (one with an `id`, a `ref` or `actions`, or of another
   * kind), ends the run: the items before it are sent, nothing from it on, and the run's answer is
   * the error that names it. The items a run returns are judged the same way.
   *
   * Gives whether the run goes on. `false`: it is over, and nothing of it is sent any more. The host
   * cancelled it, an item ended it, it sent more than a run may (§4.5; of a text, the lines that still
   * fit are shown), or it has answered. It never
   * throws, so it is safe in a runtime's output callback. End the program at `false`: a system call
   * that writes answers `EPIPE`, as for a closed pipe; a callback that may throw throws. After a
   * cancel or too much output the host waits a second at most, then restarts the worker (§4.4).
   */
  emit(items: Item[]): boolean;
  /**
   * What the program prints, on one of its streams: call it at each write, as it comes. A run's
   * first writes are sent at once, so a program that prints and then never yields has shown what it
   * printed; one that prints much is sent in one message each 40 ms, and only what it printed since
   * the last is lost if it hangs. All of it comes before what `emit` sends next, a `step`, an
   * `input` that asks, and the run's answer or error. The host shows it as one text, wherever the
   * writes were cut (docs/protocol.md §5.3), an item for each change of stream: a run may have
   * 20,000 (§4.5). Like `emit`, it never throws, and gives `false` once the run is over.
   */
  print(stream: "stdout" | "stderr", text: string): boolean;
  /**
   * Hands the reader a file (docs/protocol.md §5.3, D194): `name` as it is saved, no path, and its
   * content, a text in UTF-8. The host shows the name, the size and a Download button. An output that
   * names the kind `application/vnd.playground.file+json` in its `kinds` may call it, where
   * `host.kinds` has that kind; at most 9 MiB (`MAX_FILE_DATA_LENGTH`). Sent as `emit` sends an item.
   */
  file(name: string, content: string | ArrayBuffer | Uint8Array): boolean;
  /**
   * A canvas for a program that moves (docs/protocol.md §5.2.2, D203), one for a run:
   *
   *   const canvas = await ctx.canvas({ width: 400, height: 300, alt: "A pendulum" });
   *   await canvas?.animate((time) => draw(canvas.context, time));
   *
   * An output that names the kind `application/vnd.playground.canvas+json` in its `kinds` may call it.
   * The run goes on until the program ends or the reader stops it, and its time limit counts from the
   * last picture. Where the page gives no canvas (`host.features` has no `canvas`: the site has not turned
   * it on, the code is from elsewhere, the worker is on a remote), it is one of the worker's own, not
   * `live`, whose first picture the reader gets as an image. Where nothing can draw (`paidia check`, a page's results computed at
   * its build), the words of `alt` are sent and it is undefined. A size or an `alt` that does not fit
   * is a `TypeError`.
   */
  canvas(options: CanvasOptions): Promise<Canvas | undefined>;
  /**
   * A step of the request begins, named as the reader would name it ("the
   * phrase at line 3"): the host's time limit applies to each step, and a
   * timeout names the step (`playground/progress`, D57). Nothing once the run is over.
   */
  step(name: string): void;
  /**
   * Aborted when the host cancels the request: end the program then. `signal.throwIfAborted()` does
   * it between two parts of the work.
   */
  signal: AbortSignal;
  /**
   * The next line of the program's input, without its line feed, or `null` at the end. A run whose
   * `stdin` holds text reads that text and nothing else. Any other asks the reader for a line while
   * it waits (`playground/input`, D97), or, where the host did not name the feature `input`, is at
   * the end. So this is the one read a runtime needs: wrap its blocking read of standard input in
   * it, `new WebAssembly.Suspending(() => ctx.input())` (JSPI; Emscripten's `-sJSPI`), its entry in
   * `WebAssembly.promising`. One request at a time; a second while one waits rejects. The host stops
   * the run's clock while the reader types, for at most its hold in all across the run. Stop rejects
   * it, as the run's signal aborts.
   */
  input(prompt?: string): Promise<string | null>;
}

export interface ActionContext
  extends Omit<
    ProduceContext,
    | "trigger"
    | "range"
    | "tests"
    | "after"
    | "stdin"
    | "argv"
    | "options"
    | "session"
    | "input"
    | "canvas"
  > {
  item: string;
  action: string;
  args: unknown;
}

/** What `playground/step` asks (D95): move the checked text, which ends at `from`, as `to` says. */
export interface StepContext {
  document: TextDocument;
  /** Where the host holds the end of the checked text; absent when nothing is checked yet. */
  from?: Position;
  /** One step on or back, or the place of the document to check up to. */
  to: StepParams["to"];
  host: HostInfo;
  /** Aborted when the host cancels the step, or a newer one supersedes it. */
  signal: AbortSignal;
}

/** What `playground/inspect` asks (D95): the detail of one tag of an item this worker produced. */
export interface InspectContext {
  document: TextDocument;
  output: string;
  /** The item's id. */
  item: string;
  /** The tag's id. */
  tag: string;
  host: HostInfo;
  signal: AbortSignal;
}

/** What `serve()` gives back: what a worker sends of its own accord. */
export interface Serving {
  /**
   * The ranges of `document` the worker has not finished checking (`playground/checking`, D95);
   * none when all is checked. Sent only where the host named `checking`. The host keeps the newest
   * of at most 30 a second, so a worker may say it as often as it likes; the last one counts.
   * Ranges that touch or overlap are sent as one, and past `MAX_CHECKING_RANGES` the rest as one
   * span with the last: what is still checked is never said to be checked.
   */
  checking(document: Pick<TextDocument, "uri" | "version">, ranges: Range[]): void;
  /**
   * The worker's interrupt word (docs/protocol.md §4.4, D165), for a runtime that can poll one while
   * it computes: the host stores 2 at index 0 when the run named at index 1 is cancelled or out of
   * time. Store 0 there when you take it, and throw `RpcError` with `RequestCancelled` (-32800).
   * `serve()` names the run at index 1. After its first `await` a run is named only while the
   * worker has begun nothing else, but for runs that wait for a line: with two, `serve()` cannot
   * tell which goes on. A run that is not named ends as it would without a word. Undefined unless
   * the variant declares the feature `interrupt` and its frame is isolated.
   */
  readonly interrupt: Int32Array | undefined;
}

/**
 * The language server's other handlers, by the name of LSP's method (docs/protocol.md §4.1.1, D215): one
 * for each question the page asks. Its parameters are checked before it is called, and its answer
 * after. `document` is the open document that the parameters name, and undefined for a method that is
 * about none (`…/resolve`, `workspace/textDocumentContent`).
 */
export type Requests = {
  [K in keyof typeof QUERIES as (typeof PUBLISHED)[K]["name"]]?: (
    params: (typeof QUERIES)[K] extends { readonly asks: infer S }
      ? Infer<S>
      : Infer<(typeof PUBLISHED)[K]["params"]>,
    signal: AbortSignal,
    document: (typeof PUBLISHED)[K] extends { readonly document: unknown }
      ? TextDocument
      : undefined,
  ) =>
    | Answer<Infer<(typeof QUERIES)[K]["answer"]>>
    | Promise<Answer<Infer<(typeof QUERIES)[K]["answer"]>>>;
};

/** What a handler answers. Where `null` is an answer, so is nothing at all. */
export type Answer<T> = T | (null extends T ? undefined : never);

export type Status = "ok" | "error";
/**
 * What a produce or an action handler returns: a status, or a status with the items to show. An `async`
 * handler that returns nothing but the word writes `"ok" as const`, since TypeScript reads a plain `"ok"`
 * there as any string.
 */
export type Produced = Status | { status: Status; items?: Item[] };

export interface Server {
  name: string;
  version?: string;
  /**
   * Features to name (D84): the additions this worker understands (docs/protocol.md §4.1). `steps`,
   * `inspect` and `viewRange` are named for the server that has `step`, `inspect` or `viewRange`.
   * Left out of the capability when empty, so a worker that names none is as version 1 was. A list
   * the host would not read (a name not of a feature's form, a letter then up to 31 letters and
   * digits, or more than `MAX_FEATURES` names) is a `TypeError` of `serve()`; a name of that form
   * that no host knows is ignored.
   */
  features?: string[];
  /**
   * What no handler says of itself, as LSP's server capabilities: trigger characters, the legend of the
   * semantic tokens, the schemes of a library's files, the kinds of code actions. Each handler turns its
   * own capability on (`hover`, `completion`, those of `requests`); what is given here is put into
   * that, and wins.
   */
  capabilities?: Record<string, unknown>;
  /**
   * Diagnostics of a document, published after each open and change. An error it throws goes to the
   * console, and the document gets one diagnostic that says the checker failed; so it is with a list
   * that does not fit the protocol. A check that was cancelled (`RpcError` with `RequestCancelled`,
   * an `AbortError`) publishes nothing.
   *
   * `signal` is aborted once a newer text of the document came, or it was closed: nobody reads the answer
   * then. Look at it (`signal.throwIfAborted()`) before each long part of the work, and where a check
   * has waited for a compiler that serves one caller at a time.
   */
  diagnose?(
    document: TextDocument,
    signal: AbortSignal,
  ): ServerDiagnostic[] | Promise<ServerDiagnostic[]>;
  /**
   * How long the reader has to stop typing before `diagnose` is called, in ms (default 0). For a check
   * that takes longer than a key: of the texts that come in between, only the last is checked. A document
   * that opens is checked at once.
   */
  diagnoseAfter?: number;
  hover?(document: TextDocument, position: Position): string | null | Promise<string | null>;
  completion?(
    document: TextDocument,
    position: Position,
  ): CompletionItem[] | Promise<CompletionItem[]>;
  /** One function for each output that the manifest declares, by its id. */
  produce?: Record<string, (ctx: ProduceContext) => Produced | Promise<Produced>>;
  /**
   * The outputs, by id, whose runs each have a state of their own, so that several may be under way at
   * the same time (D184). The runs and actions of all others go in turn: each begins when the one
   * before has ended, and its time counts from then. So two that share an interpreter, a patched
   * `console` or a variable never mix. A program that waits for its reader then holds up the other
   * playgrounds of the page: give each run its own state, and name the output here.
   *
   * Without the list, Run and the actions go in turn, and what an edit or the page asks for (the
   * triggers `change` and `demand`) begins at once, as it must not wait for a long program. Where
   * those outputs share something with Run, give the list without them; an empty one puts every
   * output in turn. An id with no function in `produce` is a `TypeError` of `serve()`.
   */
  sideBySide?: readonly string[];
  action?(ctx: ActionContext): Produced | Promise<Produced>;
  /**
   * `playground/step` (feature `steps`, D95): where the checked text ends after the step, as a
   * position of the document; the start of the document when nothing is checked.
   */
  step?(ctx: StepContext): Position | Promise<Position>;
  /**
   * `playground/inspect` (feature `inspect`, D95): the Markdown for a tag, and the range of the
   * document it stands for; `null` for a tag with nothing to say.
   */
  inspect?(ctx: InspectContext): InspectResult | null | Promise<InspectResult | null>;
  /** `playground/viewRange` (feature `viewRange`, D95): the lines of `document` the reader sees. */
  viewRange?(document: TextDocument, range: Range): void;
  /** The page no longer shows items holding `refs`, nor holds the `sessions` (D98). */
  release?(refs: string[], sessions: string[]): void;
  /** Forget the session named, or every one when none is (D98). */
  reset?(session?: string): void | Promise<void>;
  /**
   * What else the language server answers: `"textDocument/definition": (params, signal, document) => …`.
   * A method the page never asks for is a `TypeError` of `serve()`, and so is one that `hover` or
   * `completion` answers already, and one that goes on from a question with no handler
   * (`completionItem/resolve` without a completion). An error it throws goes out and to the console, and so
   * does one that names the place where an answer does not fit its method: the page shows no error of these.
   */
  requests?: Requests;
}

/** Where messages come from and go to: by default the worker's own scope. */
export interface Endpoint {
  post(message: string): void;
  listen(handler: (message: string) => void): void;
}

function scopeEndpoint(): Endpoint {
  const scope = globalThis as unknown as {
    postMessage(message: string): void;
    addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  };
  return {
    post: (message) => scope.postMessage(message),
    listen: (handler) =>
      scope.addEventListener("message", (event) => {
        if (typeof event.data === "string") handler(event.data);
      }),
  };
}

/** The largest message a worker on stdio accepts: the host's own cap (docs/protocol.md §3.1). */
const STDIO_MAX_BYTES = 16 * 1024 * 1024;

/**
 * An endpoint on the process's stdin and stdout, JSON-RPC with LSP's framing
 * (`Content-Length`): how a worker runs on a remote (docs/protocol.md §3.2).
 * `serve(server, stdioEndpoint())` gives the same handlers as in a browser
 * worker. stdout carries only frames: log to stderr. The worker ends when stdin
 * does, and on the `exit` notification.
 */
export function stdioEndpoint(): Endpoint {
  const scope = globalThis as { close?: () => void };
  scope.close ??= () => process.exit(0);
  return {
    post: (message) => {
      process.stdout.write(encodeFrame(message));
    },
    listen: (handler) => {
      const decoder = new FrameDecoder(STDIO_MAX_BYTES);
      process.stdin.on("data", (chunk: Uint8Array) => {
        try {
          for (const message of decoder.push(chunk)) handler(message);
        } catch (error) {
          console.error(messageOf(error));
          process.exit(1);
        }
      });
    },
  };
}

class Cancelled extends Error {}

/** How long a run waits for the answers of stopped ones before it begins beside them, in ms (D184). */
const STOPPED_MS = 100;

/** Whether work ended because it was cancelled: by the host, a runtime's interrupt or an `AbortSignal`. */
const isCancel = (error: unknown): boolean =>
  error instanceof Cancelled ||
  (error instanceof RpcError && error.code === ErrorCodes.RequestCancelled) ||
  (error instanceof Error && error.name === "AbortError");

/** What an error says. A compiler's runtime may throw an object that is no `Error`, with a `message` all the same. */
const messageOf = (error: unknown): string => {
  const said = error instanceof Error ? error.message : member(error, "message");
  return typeof said === "string" ? said : String(error);
};

/** The protocol's methods by name: a message is handled by its row (docs/plan.md D133). */
const ROWS: ReadonlyMap<string, Method> = /* @__PURE__ */ new Map(
  Object.values<Method>(METHOD).map((row) => [row.name, row]),
);

/** The questions of the page whose answers the table defers, each with its row (`queries.ts`). */
const QUESTIONS: ReadonlyMap<string, Query> = /* @__PURE__ */ new Map(
  Object.entries<Query>(QUERIES).map(([key, query]) => [
    METHOD[key as keyof typeof QUERIES].name,
    query,
  ]),
);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Capabilities with more put in: members of objects one by one, else the one put in. LSP's `true`
 * says less than the options it stands for, and leaves them.
 */
function withCapabilities(have: unknown, more: unknown): unknown {
  if (!isObject(have)) return more;
  if (!isObject(more)) return more === true ? have : more;
  const out = { ...have };
  for (const [key, value] of Object.entries(more))
    out[key] = Object.hasOwn(have, key) ? withCapabilities(have[key], value) : value;
  return out;
}

/** What a request's handler has beside its parameters. */
interface Run {
  /** The request's id, as the host gave it. */
  readonly id: Id;
  readonly signal: AbortSignal;
  /** What it may still send. */
  readonly left: Left;
  emit(items: Item[]): boolean;
  file: ProduceContext["file"];
  print(stream: Stream, text: string): boolean;
  step(name: string): void;
  /** Sends what the run has printed, before it asks the reader. */
  flush(): void;
}

/**
 * A method the library handles itself, and whether its parameters are checked by the row first:
 * a request that does not fit is answered with `InvalidParams`, a notification dropped.
 * `initialize`, `shutdown` and `exit` read nothing of theirs, and a client may send `null` where
 * LSP says none.
 */
interface Handling {
  readonly checked: boolean;
  /** What a question asks and answers, which its row does not say. */
  readonly query?: Query | undefined;
  readonly handle: (params: never, run: Run) => unknown;
}

/** The most faults of one message that an error names: a list may have one in each entry. */
const MAX_FAULTS = 3;

/** What `diagnose` gives. */
const DIAGNOSTICS = /* @__PURE__ */ array(diagnostic);

/**
 * What is wrong with what the worker says by its method's row, as the host judges it
 * (docs/protocol.md §4.5): `schema` (a request's `result`, or a notification's `params`), and each
 * entry of the lists the row judges one by one (the items of a run); undefined if nothing is. Each
 * fault is named with its place, the first `MAX_FAULTS` of many. The value is checked as it is,
 * before JSON: one that JSON changes (`NaN`, a `toJSON`) may still fit here and not there.
 */
function unfit(row: Method, schema: Schema<unknown>, value: unknown): string | undefined {
  const read = validate(schema, value);
  if (!read.ok) return formatIssues(read.issues, MAX_FAULTS);
  for (const [list, entry] of Object.entries(row.entries ?? {})) {
    const entries: unknown = (value as Record<string, unknown>)[list];
    if (!Array.isArray(entries)) continue;
    for (const [i, one] of entries.entries()) {
      const fits = validate(entry, one);
      if (!fits.ok)
        return formatIssues(
          fits.issues.map(({ path, message }) => ({
            path: path ? `${list}[${i}].${path}` : `${list}[${i}]`,
            message,
          })),
          MAX_FAULTS,
        );
    }
  }
  return undefined;
}

/** The items of a run's answer, if it has a list of them. */
function itemsOf(answer: unknown): Item[] | undefined {
  const items =
    typeof answer === "object" && answer !== null
      ? (answer as { items?: unknown }).items
      : undefined;
  return Array.isArray(items) ? (items as Item[]) : undefined;
}

/**
 * A message's JSON, `method` the one it is of or answers. One longer than `MAX_MESSAGE_LENGTH` is an
 * `RpcError` here, as the host would drop it.
 */
function encode(method: string, message: object): string {
  const text = JSON.stringify(message);
  if (text.length > MAX_MESSAGE_LENGTH)
    throw new RpcError(
      ErrorCodes.InternalError,
      `${method}: a message of ${text.length} characters is longer than ${MAX_MESSAGE_LENGTH}`,
    );
  return text;
}

/**
 * The document of a run that comes with a text of its own: the reader's code starts at line
 * `firstLine` of it, and the hidden text after the code is the open document's. A text that ends
 * before that line is refused.
 */
function documentWith(open: TextDocument, text: string, firstLine: number): TextDocument {
  let codeStart = 0;
  for (let line = 0; line < firstLine; line++) {
    codeStart = text.indexOf("\n", codeStart) + 1;
    if (codeStart === 0)
      throw new RpcError(
        ErrorCodes.InvalidParams,
        `textDocument.firstLine: the text has no line ${firstLine}`,
      );
  }
  const codeEnd = Math.max(codeStart, text.length - (open.text.length - open.codeEnd));
  return { ...open, text, firstLine, codeStart, codeEnd };
}

type Answering = (
  params: never,
  signal: AbortSignal,
  document: TextDocument | undefined,
) => unknown;

/** A server's handlers of the page's questions, by method, and the capabilities they and it offer. */
function languageServer(server: Server) {
  const handlers = new Map<string, Answering>();
  // Bound to the server: a class's methods keep their `this`.
  const hover = server.hover?.bind(server);
  const completion = server.completion?.bind(server);
  type Asks = { position: Position };
  if (hover)
    handlers.set(METHOD.hover.name, async ({ position }: Asks, _, document) => {
      const value = await hover(document as TextDocument, position);
      return typeof value === "string" ? { contents: { kind: "markdown", value } } : value;
    });
  if (completion)
    handlers.set(METHOD.completion.name, ({ position }: Asks, _, document) =>
      completion(document as TextDocument, position),
    );
  for (const [method, handler] of Object.entries(server.requests ?? {})) {
    if (handler === undefined) continue;
    if (!QUESTIONS.has(method))
      throw new TypeError(`serve: requests: the page never asks for ${method}`);
    if (handlers.has(method))
      throw new TypeError(`serve: requests: ${method} has a handler of its own beside it`);
    handlers.set(method, handler as Answering);
  }
  let offers: unknown = { textDocumentSync: 1 };
  for (const method of handlers.keys())
    offers = withCapabilities(offers, QUESTIONS.get(method)?.offers);
  const capabilities = withCapabilities(offers, server.capabilities ?? {}) as Record<
    string,
    unknown
  >;
  for (const method of handlers.keys()) {
    const { needs, follows } = QUESTIONS.get(method) as Query;
    if (needs !== undefined && member(capabilities, ...needs.split(".")) === undefined)
      throw new TypeError(`serve: ${method} needs capabilities.${needs}`);
    if (follows !== undefined && !handlers.has(METHOD[follows].name))
      throw new TypeError(`serve: ${method} needs a handler of ${METHOD[follows].name}`);
  }
  return { handlers, capabilities };
}

/**
 * Runs `server` on `endpoint` until the worker ends; gives what it sends of its own accord.
 *
 * A server that has to load first (a WebAssembly module, a library's files) is given as a promise:
 * `serve(start())`. The frame is told that the worker is starting (`self.playground.starting`): messages wait,
 * and a promise that rejects makes this variant unavailable, so the host tries the next.
 */
export function serve(
  server: Server | PromiseLike<Server>,
  endpoint: Endpoint = scopeEndpoint(),
): Serving {
  if (!("then" in server)) return serveNow(server, endpoint);
  let serving: Serving | undefined;
  const loading = Promise.resolve(server).then((loaded) => {
    serving = serveNow(loaded, endpoint);
  });
  world()?.starting(loading);
  return {
    interrupt: world()?.interrupt,
    // Before the server is there, no document is.
    checking: (document, ranges) => serving?.checking(document, ranges),
  };
}

function serveNow(server: Server, endpoint: Endpoint): Serving {
  const implied = [
    ...(server.inspect ? ["inspect"] : []),
    ...(server.step ? ["steps"] : []),
    ...(server.viewRange ? ["viewRange"] : []),
  ];
  const features = [...new Set([...(server.features ?? []), ...implied])];
  const listed = validate(featureList(MAX_FEATURES), features);
  if (!listed.ok) throw new TypeError(`serve: features: ${formatIssues(listed.issues)}`);
  const none = server.sideBySide?.find((id) => !Object.hasOwn(server.produce ?? {}, id));
  if (none !== undefined)
    throw new TypeError(`serve: sideBySide: no function for the output ${none}`);
  const { handlers, capabilities } = languageServer(server);
  const interrupt = world()?.interrupt;
  const documents = new Map<string, TextDocument>();
  /** What goes with each document (D179), told before the text it is for. */
  const contexts = new Map<string, DocumentContext>();
  /** The document of a text just told. */
  const documentOf = (
    told: Pick<TextDocument, "uri" | "languageId" | "version" | "text">,
  ): TextDocument => {
    const context = contexts.get(told.uri) ?? NO_CONTEXT;
    const { files, firstLine, codeStart, afterLength, settings } = context;
    const codeEnd = Math.max(codeStart, told.text.length - afterLength);
    return { ...told, files, firstLine, codeStart, codeEnd, ...(settings ? { settings } : {}) };
  };
  /** The requests under way: what stops each, and when its answer went out. */
  const running = new Map<Id, { readonly controller: AbortController; answered?: Promise<void> }>();
  /** Those of them that are runs or actions. */
  const runs = new Set<Id>();
  /**
   * What the worker has begun and not ended: a request, by its id, or a check of a document. Not a
   * run that waits for a line.
   */
  const begun = new Set<Id | TextDocument>();
  /**
   * Names in the interrupt word the request that computes from here on (D165): `now`, else the only
   * thing begun; 0 where that is no request, or one of several. An interrupt for another is cleared.
   */
  const computes = (now: Id | TextDocument | undefined = begun.size === 1 ? [...begun][0] : 0) => {
    if (!interrupt) return;
    const id = typeof now === "number" ? now : 0;
    if (Atomics.load(interrupt, 1) === id) return;
    // In this order: once the id is there, an interrupt is for this run, and stays.
    Atomics.store(interrupt, 1, 0);
    Atomics.store(interrupt, 0, 0);
    Atomics.store(interrupt, 1, id);
  };
  /** Does the work of a request or a check, which is named until it first waits. */
  const begin = async <T>(it: Id | TextDocument, work: () => T): Promise<Awaited<T>> => {
    begun.add(it);
    computes(it);
    try {
      const result = work();
      computes();
      return await result;
    } finally {
      begun.delete(it);
      computes();
    }
  };
  const send = (message: { readonly method: string }) =>
    endpoint.post(encode(message.method, message));

  /**
   * Sends one message of a run's items; whether the run may send more. The message that goes past
   * what the host takes is sent too: by it the host knows, and ends the run (docs/plan.md D186).
   */
  const say = (
    { id: request, left }: Run,
    items: readonly Item[],
    text = JSON.stringify(notification(METHOD.items.name, { request, items })),
  ): boolean => {
    endpoint.post(text);
    left.items -= items.length;
    left.lines -= linesIn(items);
    left.length -= text.length;
    return left.items >= 0 && left.lines >= 0 && left.length >= 0;
  };
  /** The error of a run that sent more than it may. */
  const tooLong = () =>
    new RpcError(ErrorCodes.OutputTooLong, `${METHOD.items.name}: more than one run may send`);

  /**
   * Sends a run's items (`ctx.emit`, and an answer's too long for its message): checked by the row
   * of `playground/items`. The error that ends the run if one does not fit, cannot be cut or is more
   * than the run may send: the items before it are sent, nothing from it on. Of a text that goes past
   * what the run may send, the lines that it may go first, in a message that the host shows.
   */
  const stream = (run: Run, items: readonly Item[]): RpcError | undefined => {
    const name = METHOD.items.name;
    const { id: request } = run;
    const wrong = unfit(METHOD.items, METHOD.items.params, { request, items });
    const misfit =
      wrong === undefined
        ? items.length
        : items.findIndex(
            (one) =>
              unfit(METHOD.items, METHOD.items.params, { request, items: [one] }) !== undefined,
          );
    const sent = items.slice(0, Math.max(misfit, 0));
    const ended =
      wrong === undefined
        ? undefined
        : new RpcError(
            ErrorCodes.InternalError,
            `${name}: the items do not fit the protocol: ${wrong}`,
          );
    if (sent.length === 0) return ended;
    const whole = JSON.stringify(notification(name, { request, items: sent }));
    if (within(run.left, sent, whole.length)) return post(run, sent, whole) ?? ended;
    const frame = JSON.stringify(notification(name, { request, items: [] })).length;
    const [some, rest] = cutAt(run.left, sent, frame);
    return post(run, some) ?? post(run, rest) ?? ended;
  };

  /**
   * Sends items that fit the protocol in as many messages as they need, each item cut into `pieces` where
   * it must be; `whole` is the JSON of one message with them all. The error that ends the run if
   * one cannot be cut or is more than the run may send.
   */
  const post = (
    run: Run,
    sent: readonly Item[],
    whole = JSON.stringify(notification(METHOD.items.name, { request: run.id, items: sent })),
  ): RpcError | undefined => {
    if (sent.length === 0) return undefined;
    if (whole.length <= MAX_MESSAGE_LENGTH) return say(run, sent, whole) ? undefined : tooLong();
    const name = METHOD.items.name;
    const frame = JSON.stringify(notification(name, { request: run.id, items: [] })).length;
    let batch: Item[] = [];
    let length = frame;
    let more = true;
    const flush = () => {
      if (batch.length > 0) more = say(run, batch);
      batch = [];
      length = frame;
    };
    for (const piece of sent.flatMap(pieces)) {
      // An item's JSON, and the comma before it.
      const size = JSON.stringify(piece).length + 1;
      if (frame + size > MAX_MESSAGE_LENGTH) {
        flush();
        return new RpcError(
          ErrorCodes.InternalError,
          `${name}: an item of ${size} characters is longer than a message of ${MAX_MESSAGE_LENGTH}, and only a text or ANSI item that appends, with no id, ref or actions, is cut`,
        );
      }
      if (length + size > MAX_MESSAGE_LENGTH) flush();
      if (!more) return tooLong();
      batch.push(piece);
      length += size;
    }
    flush();
    return more ? undefined : tooLong();
  };
  /** When the run `id` is answered, if it was stopped and is not yet. */
  const answerOfStopped = (id: Id) => {
    const { controller, answered } = running.get(id) ?? {};
    return controller?.signal.aborted ? [answered] : [];
  };
  /** Settles once no run that goes in turn is under way or waits; undefined while there is none. */
  let last: Promise<unknown> | undefined;
  /**
   * Computes a run of `output` that `trigger` asked for, or an action: at once, or in its turn (D184),
   * and then the run is not begun until then, so an interrupt is for the one that computes. One
   * stopped while it waits never begins.
   *
   * It begins behind the answer of a run that was stopped, or after `STOPPED_MS` without one: a program
   * that computed through Stop has ended by then, and its answer must not wait for the next program, or
   * the host takes it for one that goes on (D180).
   */
  const compute = <T>(
    output: string,
    trigger: Trigger | "action",
    run: Run,
    work: () => T | Promise<T>,
  ) => {
    const { id, signal } = run;
    runs.add(id);
    const starts = async (): Promise<T> => {
      // Before it computes: the host then knows which runs have begun (D180).
      say(run, []);
      return work();
    };
    const beside =
      server.sideBySide?.includes(output) ?? (trigger === "change" || trigger === "demand");
    // One that an edit asked for hurries nobody, so it does not wait for the ones before it.
    const stopped = trigger === "change" ? [] : [...runs].flatMap(answerOfStopped);
    const before = beside ? undefined : last;
    const first =
      stopped.length === 0
        ? before
        : Promise.all([
            before,
            Promise.race([
              Promise.allSettled(stopped),
              new Promise((r) => setTimeout(r, STOPPED_MS)),
            ]),
          ]);
    let mine: Promise<T>;
    if (first) {
      begun.delete(id);
      mine = new Promise<unknown>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Cancelled()), { once: true });
        void first.then(resolve);
      }).then(() => begin(id, starts));
    } else mine = starts();
    if (beside) return mine;
    const all = Promise.allSettled([before, mine])
      // Its answer too: the next program may compute at once.
      .then(() => Promise.allSettled([running.get(id)?.answered]))
      .then(() => {
        if (last === all) last = undefined;
      });
    last = all;
    return mine;
  };
  let initialized = false;
  let host: HostInfo = { features: [], kinds: [] };
  /** The worker's own requests of the host, each waiting for its answer (D97). */
  const asked = new Map<Id, (answer: ResponseMessage) => void>();
  let asks = 0;
  /** The run `id` waits for something of the page's; and it goes on, unless it ended without waiting for it. */
  const rests = (id: Id) => {
    begun.delete(id);
    computes();
  };
  const goes = (id: Id) => {
    if (running.has(id)) begun.add(id);
    computes();
  };
  /** Asks the host something for a run, which waits for the answer; Stop rejects it. */
  const ask = <P, R>(row: Method<P, R>, run: Run, params: P): Promise<R> => {
    const { id: produce, signal, flush } = run;
    rests(produce);
    const id = `${row.name.replace("playground/", "")}-${++asks}`;
    return new Promise<R>((resolve, reject) => {
      const cancelled = () => {
        done();
        reject(new Cancelled());
      };
      const done = () => {
        asked.delete(id);
        signal.removeEventListener("abort", cancelled);
      };
      asked.set(id, ({ result, error }) => {
        done();
        goes(produce);
        const answer = validate(row.result as Schema<R>, result);
        if (error)
          reject(
            error.code === ErrorCodes.RequestCancelled ? new Cancelled() : new Error(error.message),
          );
        else if (!answer.ok) reject(new Error(`${row.name}: ${formatIssues(answer.issues)}`));
        else resolve(answer.value);
      });
      signal.addEventListener("abort", cancelled, { once: true });
      flush();
      send(request(id, row.name, params));
    });
  };

  /**
   * `ctx.input` of one produce (D97): the lines of `stdin` where it holds text, else the reader
   * through the host where it named `input`.
   */
  const inputOf = (run: Run, stdin: string | undefined) => {
    const given = stdin ? stdin.split(/\r?\n/) : undefined;
    if (given?.at(-1) === "") given.pop();
    let next = 0;
    let waiting = false;
    return async (prompt?: string): Promise<string | null> => {
      if (run.signal.aborted) throw new Cancelled();
      if (given || !host.features.includes("input")) return given?.[next++] ?? null;
      if (waiting) throw new Error("input: one request at a time");
      waiting = true;
      try {
        const answer = await ask(METHOD.input, run, {
          request: run.id,
          // The end of a longer prompt: what the program printed last, next to where it asks.
          ...(prompt === undefined ? {} : { prompt: prompt.slice(-MAX_INPUT_PROMPT_LENGTH) }),
        });
        return "text" in answer ? answer.text : null;
      } finally {
        waiting = false;
      }
    };
  };

  /** The canvas of each run that goes on (D203), by its request. */
  const canvases = new Map<Id, ReturnType<typeof canvasOf>>();
  const canvasFor = (run: Run) => {
    const { id, signal, emit } = run;
    const give = host.features.includes("canvas") ? world()?.canvas : undefined;
    const picture = world()?.picture;
    const canvas = canvasOf({
      signal,
      ask: give ? (params) => ask(METHOD.canvas, run, { ...params, request: id }) : undefined,
      // The host numbers its requests, and the frame keeps a canvas by that number.
      take: () => (give as NonNullable<typeof give>)(Number(id)),
      keep: (last) => picture?.(Number(id), last),
      say: (state) => send(notification(METHOD.canvasState.name, { request: id, ...state })),
      emit,
      kinds: host.kinds,
      rests: () => rests(id),
      computes: () => goes(id),
    });
    canvases.set(id, canvas);
    return canvas;
  };

  /** The check of each open document's newest text. */
  const checks = new Map<string, AbortController>();
  /**
   * Checks a document once `after` ms have passed with no newer text, and says what was found. It never
   * rejects: nobody waits for it.
   */
  const publish = async (document: TextDocument, after = 0): Promise<void> => {
    // One that answers the editor and finds no errors says so of each version: the host then knows that it is
    // through with the text (docs/protocol.md §4.4). One with outputs alone is not asked.
    const diagnose = server.diagnose?.bind(server) ?? (handlers.size > 0 ? () => [] : undefined);
    if (!diagnose) return;
    const { uri, version, text, firstLine, codeStart } = document;
    const controller = new AbortController();
    const { signal } = controller;
    checks.get(uri)?.abort();
    checks.set(uri, controller);
    if (after > 0) await new Promise((resolve) => setTimeout(resolve, after));
    if (signal.aborted) return;
    const say = (diagnostics: readonly ServerDiagnostic[]) => {
      // A newer version arrived meanwhile: its own diagnostics follow.
      if (signal.aborted) return;
      send(notification(METHOD.diagnostics.name, { uri, version, diagnostics }));
    };
    try {
      const found = await begin(document, () => diagnose(document, signal));
      // Held to the protocol as an answer is: the page drops what does not fit, and says nothing.
      const read = validate(DIAGNOSTICS, found);
      if (!read.ok)
        throw new Error(
          `the diagnostics do not fit the protocol: ${formatIssues(read.issues, MAX_FAULTS)}`,
        );
      say(found);
    } catch (error) {
      if (isCancel(error)) return;
      console.error(`${server.name}: diagnose failed:`, error);
      const message = `The checker failed: ${messageOf(error)}`;
      const [line = ""] = text.slice(codeStart).split("\n", 1);
      const start = { line: firstLine, character: 0 };
      const range = { start, end: { line: firstLine, character: line.length } };
      say([{ range, severity: 1, code: CHECKER_FAILED, source: server.name, message }]);
    }
  };

  const uriOf = (params: unknown): unknown =>
    (params as { textDocument?: { uri?: unknown } } | undefined)?.textDocument?.uri;
  const openAt = (uri: unknown) => (typeof uri === "string" ? documents.get(uri) : undefined);
  const doc = (params: unknown): TextDocument => {
    const uri = uriOf(params);
    const document = openAt(uri);
    if (!document) throw new RpcError(ErrorCodes.InvalidParams, `no open document ${String(uri)}`);
    return document;
  };

  const settle = (produced: Produced) =>
    typeof produced === "string" ? { status: produced } : produced;

  const requests = new Map<Method, Handling>();
  const notifications = new Map<Method, Handling>();
  const on = <P>(
    row: Method<P>,
    checked: boolean,
    handle: (params: P, run: Run) => unknown,
    query?: Query,
  ): void =>
    void (row.kind === "request" ? requests : notifications).set(row, {
      checked,
      query,
      handle: handle as Handling["handle"],
    });

  on(METHOD.initialize, false, (params) => {
    initialized = true;
    host = { ...hostNegotiation(params), kinds: hostKinds(params) };
    const experimental = {
      ...(capabilities["experimental"] as object | undefined),
      playground: { version: PROTOCOL_VERSION, ...(features.length > 0 ? { features } : {}) },
    };
    return {
      capabilities: { ...capabilities, experimental },
      serverInfo: { name: server.name, ...(server.version ? { version: server.version } : {}) },
    };
  });
  on(METHOD.shutdown, false, () => null);
  // Bound to the server, as `languageServer` does it.
  const action = server.action?.bind(server);
  const step = server.step?.bind(server);
  const inspect = server.inspect?.bind(server);
  const viewRange = server.viewRange?.bind(server);
  for (const [method, answers] of handlers) {
    const row = ROWS.get(method) as Method;
    on(
      row,
      true,
      async (params, { signal }) => {
        const document = row.document && doc(params);
        try {
          return (await answers(params as never, signal, document)) ?? null;
        } catch (error) {
          // The page shows no error of the editor's questions: the author finds it here.
          if (!signal.aborted && !isCancel(error))
            console.error(`${server.name}: ${method} failed:`, error);
          throw error;
        }
      },
      QUESTIONS.get(method),
    );
  }
  on(METHOD.produce, true, async (p, ctx) => {
    const { emit, file, print, step, signal } = ctx;
    // The server's own output: not `constructor` or `toString` from Object.prototype.
    const outputs = server.produce;
    const run = outputs && Object.hasOwn(outputs, p.output) ? outputs[p.output] : undefined;
    if (!run) throw new RpcError(ErrorCodes.InvalidParams, `no output ${p.output}`);
    const open = doc(p);
    const { text, firstLine = 0 } = p.textDocument;
    const document = text === undefined ? open : documentWith(open, text, firstLine);
    const after = document.text.slice(document.codeEnd).replace(/^\n|\n$/g, "");
    const canvas = canvasFor(ctx);
    const given: ProduceContext = {
      document,
      trigger: p.trigger,
      ...(p.range ? { range: p.range } : {}),
      ...(p.tests === undefined ? {} : { tests: p.tests }),
      ...(after === "" ? {} : { after }),
      ...(p.args === undefined ? {} : { args: p.args }),
      ...(p.stdin === undefined ? {} : { stdin: p.stdin }),
      ...(p.argv === undefined ? {} : { argv: p.argv }),
      options: { ...p.options },
      ...(p.session === undefined ? {} : { session: p.session }),
      host,
      emit,
      file,
      print,
      step,
      signal,
      input: inputOf(ctx, p.stdin),
      canvas: canvas.canvas,
    };
    const work = async () => {
      const produced = await run(given);
      await canvas.done();
      return produced;
    };
    try {
      return settle(await compute(p.output, p.trigger, ctx, work));
    } finally {
      canvas.end();
      canvases.delete(ctx.id);
    }
  });
  if (action)
    on(METHOD.action, true, async (p, ctx) => {
      const { emit, file, print, step, signal } = ctx;
      const given: ActionContext = {
        document: doc(p),
        item: p.item,
        action: p.action,
        args: p.args,
        host,
        emit,
        file,
        print,
        step,
        signal,
      };
      return settle(await compute(p.output, "action", ctx, () => action(given)));
    });
  if (step)
    on(METHOD.step, true, async (p, { signal }) => {
      const position = await step({
        document: doc(p),
        ...(p.from ? { from: p.from } : {}),
        to: p.to,
        host,
        signal,
      });
      return { position };
    });
  if (inspect)
    on(METHOD.inspect, true, async (p, { signal }) => {
      const { output, item, tag } = p;
      const answer = await inspect({ document: doc(p), output, item, tag, host, signal });
      // Nothing to say is no Markdown.
      return answer ?? { contents: "" };
    });
  if (viewRange)
    on(METHOD.viewRange, true, ({ textDocument, range }) => {
      const document = documents.get(textDocument.uri);
      if (document) viewRange(document, range);
    });
  // Checked by the row: absent parameters forget every session, as an older host sends them.
  on(METHOD.reset, true, async (params) => {
    await server.reset?.(params?.session);
    return null;
  });

  on(METHOD.didOpen, true, ({ textDocument: { uri, languageId, version, text } }) => {
    const document = documentOf({ uri, languageId, version, text });
    documents.set(uri, document);
    void publish(document);
  });
  on(METHOD.didChange, true, ({ textDocument, contentChanges }) => {
    const old = documents.get(textDocument.uri);
    if (!old) return;
    const document = documentOf({
      uri: old.uri,
      languageId: old.languageId,
      version: textDocument.version,
      text: applyChanges(old.text, contentChanges as Parameters<typeof applyChanges>[1]),
    });
    documents.set(old.uri, document);
    void publish(document, server.diagnose && server.diagnoseAfter);
  });
  on(METHOD.didClose, true, ({ textDocument }) => {
    documents.delete(textDocument.uri);
    contexts.delete(textDocument.uri);
    checks.get(textDocument.uri)?.abort();
    checks.delete(textDocument.uri);
  });
  on(METHOD.documentContext, true, ({ textDocument, ...context }) => {
    contexts.set(textDocument.uri, context);
  });
  on(METHOD.cancelRequest, true, ({ id }) => running.get(id)?.controller.abort());
  on(METHOD.canvasEvents, true, (p) => canvases.get(p.request)?.hear(p.events));
  on(METHOD.release, true, ({ refs, sessions }) => server.release?.(refs, sessions ?? []));
  on(METHOD.exit, false, () => (globalThis as { close?: () => void }).close?.());

  /** The parameters, if the row does not check them or they fit; else why not. */
  const fits = (row: Method, { checked, query }: Handling, params: unknown): string | undefined => {
    if (!checked) return undefined;
    const read = validate(query?.asks ?? row.params, params);
    return read.ok ? undefined : `${row.name}: ${formatIssues(read.issues, MAX_FAULTS)}`;
  };

  const handle = async (method: string, params: unknown, id: Id, signal: AbortSignal) => {
    const row = ROWS.get(method);
    if (row !== METHOD.initialize && !initialized)
      throw new RpcError(ErrorCodes.ServerNotInitialized, "not initialized");
    const handling = row && requests.get(row);
    if (row && handling) {
      const misfit = fits(row, handling, params);
      if (misfit !== undefined) throw new RpcError(ErrorCodes.InvalidParams, misfit);
      const { runItems = Infinity, runLines = Infinity, runLength = Infinity } = row.limits ?? {};
      const left: Left = { items: runItems, lines: runLines, length: runLength };
      /** What ended the run from inside `emit`: its answer, once the handler returns. */
      let ended: RpcError | undefined;
      let answered = false;
      /** Whether the host still takes what the run says. */
      const goesOn = () => !signal.aborted && ended === undefined && !answered;
      const prints = printer((items) => {
        ended ??= stream(run, items);
      });
      signal.addEventListener("abort", prints.drop, { once: true });
      const run: Run = {
        id,
        signal,
        left,
        // They never throw: a runtime whose output callback throws may be left half way (D186).
        emit: (items) => {
          if (!goesOn()) return false;
          prints.flush();
          ended ??= stream(run, items);
          return goesOn();
        },
        file: (name, content) => run.emit([fileItem(name, content)]),
        print: (to, text) => {
          if (goesOn()) prints.print(to, text);
          return goesOn();
        },
        flush: prints.flush,
        step: (name) => {
          if (!goesOn()) return;
          prints.flush();
          send(notification(METHOD.progress.name, { request: id, step: name.slice(0, 200) }));
        },
      };
      /** The handler is done: what it printed goes out, and what ended the run before is its answer. */
      const close = () => {
        prints.flush();
        answered = true;
        return ended;
      };
      // An answer the host would refuse goes out as an error that says why (docs/protocol.md §4.5).
      let answer: unknown;
      try {
        answer = await handling.handle(params as never, run);
      } catch (error) {
        throw close() ?? error;
      }
      const over = close();
      // Cancelled meanwhile: nobody waits for the answer, so none is checked, sent or written of.
      if (signal.aborted) throw new Cancelled();
      if (over) throw over;
      const fitsAnswer = (items: readonly Item[], length: number) =>
        length <= MAX_MESSAGE_LENGTH && within(left, items, length);
      const schema = handling.query?.answer ?? row.result;
      const wrong = schema && unfit(row, schema, answer);
      // A run's items in its answer go as emitted ones do where they must: streamed before it,
      // when one does not fit, or the answer is too long for a message or goes past what the run may send.
      const items = row.entries?.["items"] && itemsOf(answer);
      if (
        items &&
        (wrong !== undefined || !fitsAnswer(items, JSON.stringify(success(id, answer)).length)) &&
        unfit(row, row.result as Schema<unknown>, { ...(answer as object), items: [] }) ===
          undefined
      ) {
        const error = stream(run, items);
        if (error) throw error;
        return { ...(answer as object), items: [] };
      }
      if (wrong !== undefined) {
        const message = `${row.name}: the answer does not fit the protocol: ${wrong}`;
        // The page shows no error of the editor's questions: the author finds it here.
        console.error(`${server.name}: ${message}`);
        throw new RpcError(ErrorCodes.InternalError, message);
      }
      return answer;
    }
    throw new RpcError(ErrorCodes.MethodNotFound, `unknown method ${method}`);
  };

  const onNotification = (method: string, params: unknown) => {
    const row = ROWS.get(method);
    const handling = row && notifications.get(row);
    if (row && handling && fits(row, handling, params) === undefined)
      handling.handle(params as never, undefined as never);
  };

  endpoint.listen((text) => {
    const message = parseMessage(text);
    if (message instanceof Error) return;
    if (isNotification(message)) {
      onNotification(message.method, message.params);
      return;
    }
    if (!isRequest(message)) {
      // The host's answer to one of the worker's own requests (`ctx.input`, D97).
      const waiting =
        isResponse(message) && message.id !== null ? asked.get(message.id) : undefined;
      if (waiting && isResponse(message)) waiting(message);
      return;
    }
    const controller = new AbortController();
    const request: { controller: AbortController; answered?: Promise<void> } = { controller };
    running.set(message.id, request);
    const failed = (error: unknown): ResponseMessage =>
      controller.signal.aborted || error instanceof Cancelled
        ? failure(message.id, ErrorCodes.RequestCancelled, "cancelled")
        : error instanceof RpcError
          ? failure(message.id, error.code, error.message, error.data)
          : failure(message.id, ErrorCodes.InternalError, messageOf(error));
    request.answered = begin(message.id, () =>
      handle(message.method, message.params, message.id, controller.signal),
    )
      .then((result) => {
        if (controller.signal.aborted) throw new Cancelled();
        // An answer past `MAX_MESSAGE_LENGTH` throws here, and goes out as the error.
        endpoint.post(encode(message.method, success(message.id, result)));
      })
      .catch((error: unknown) => {
        try {
          endpoint.post(encode(message.method, failed(error)));
        } catch (long) {
          // An error whose `data` is past the limit: the reason, without the data.
          endpoint.post(encode(message.method, failed(long)));
        }
      })
      .finally(() => {
        running.delete(message.id);
        runs.delete(message.id);
      });
  });

  return {
    interrupt,
    checking(document, ranges) {
      if (!host.features.includes("checking")) return;
      send(
        notification(METHOD.checking.name, {
          textDocument: { uri: document.uri, version: document.version },
          ranges: merged(ranges),
        }),
      );
    },
  };
}

/** Whether position `a` comes before `b`. */
const before = (a: Position, b: Position) =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

/**
 * Ranges in order, those that touch or overlap joined, at most `MAX_CHECKING_RANGES` (the last
 * one reaching to the end of the rest): what a `playground/checking` may carry.
 */
function merged(ranges: readonly Range[]): Range[] {
  const sorted = ranges
    .map((r) => (before(r.end, r.start) ? { start: r.end, end: r.start } : r))
    .sort((a, b) => (before(a.start, b.start) ? -1 : before(b.start, a.start) ? 1 : 0));
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (last && (!before(last.end, r.start) || out.length === MAX_CHECKING_RANGES))
      out[out.length - 1] = { start: last.start, end: before(last.end, r.end) ? r.end : last.end };
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

/**
 * An error with a JSON-RPC code, for a handler to throw: the answer carries `code`, `message` and,
 * when given, `data`. The same constructor as the `RpcError` a client of `@paidia/core/conformance`
 * catches (D159).
 */
export class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}
