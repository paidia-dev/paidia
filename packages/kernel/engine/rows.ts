/**
 * What the kernel's eager code and the engine's both say of the protocol's rows (docs/plan.md
 * D133, D141): a row by its name, the check that a row is one of a table's, the handlers a worker's
 * method is served by, and a worker's errors: what a connection reads without the peer
 * (`../peer.ts`).
 */
import { METHOD, type Method, PlaygroundError, type WorkerMethod } from "../../protocol/index.ts";

/**
 * A worker's error answer: JSON-RPC's `code`, `message` and `data`. The same constructor as
 * `@paidia/worker`'s `RpcError`, which a worker throws to send one (D159).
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

/** A request outlived its limit; the caller decides what to restart. */
export class Timeout extends Error {
  readonly step: string | undefined;
  readonly ms: number | undefined;

  constructor(message?: string, step?: string, ms?: number) {
    super(message);
    this.name = "Timeout";
    this.step = step;
    this.ms = ms;
  }
}

/** A worker's timeout as the page's error: `timeout`, naming the output if it was a run's (D57). */
export function asTimeout(error: unknown, output: string | undefined): unknown {
  if (!(error instanceof Timeout)) return error;
  return new PlaygroundError("timeout", error.message, {
    ...(output === undefined ? {} : { output }),
    ...(error.step === undefined ? {} : { step: error.step }),
    ...(error.ms === undefined ? {} : { ms: error.ms }),
  });
}

/**
 * A run's error as the page's (D226): a limit that was over as `asTimeout` has it, and the worker's own
 * error answer as `worker-failed`, in its words. That is the one code whose message a reader is shown;
 * nothing else gets it. A language client keeps a worker's answer as it is: it reads the code.
 */
export function asRunError(error: unknown, output: string | undefined): unknown {
  if (!(error instanceof RpcError)) return asTimeout(error, output);
  const details = output === undefined ? {} : { output };
  return new PlaygroundError("worker-failed", error.message, details, { cause: error });
}

/**
 * The reason to abort a run that nobody waits for any more, where another takes its place: its
 * worker has the rest of the run's time. Any other reason ends the run on purpose (D180).
 */
export const SUPERSEDED: DOMException = Object.freeze(new DOMException("superseded", "AbortError"));

/** Takes back what was set up; a second call does nothing. */
export type Disposer = () => void;

/** What a handler learns beside the parameters. */
export interface HandlerContext {
  /**
   * Aborts when the answer is no longer wanted: the worker cancelled its request, the request it
   * belongs to was cancelled or settled, or the connection closed.
   */
  readonly signal: AbortSignal;
}

/**
 * Serves a method a worker sends. The parameters passed the row's schema; what it returns passes
 * the row's `result` before it is sent (a notification's is ignored).
 */
export type MethodHandler<P, R> = (params: P, context: HandlerContext) => R | Promise<R>;

/** A handler for the time of one request, made by `serve()`. */
export interface Serving {
  readonly row: Method;
  readonly handler: MethodHandler<never, unknown>;
}

/** A handler of a row that names what it is valid `during`, for the options of one call. */
export const serve = <P, R>(
  row: WorkerMethod<P, R> & { readonly during: readonly string[] },
  handler: NoInfer<MethodHandler<P, R>>,
): Serving =>
  Object.freeze({ row: row as Method, handler: handler as MethodHandler<never, unknown> });

/** Whose handlers and calls these are: a connection's, with its document, or (no `uri`) the engine's. */
export interface Owner {
  readonly uri?: string;
}

/** A table's rows by their names. */
export const byName = (table: Readonly<Record<string, Method>>): ReadonlyMap<string, Method> =>
  new Map(Object.values(table).map((row) => [row.name, row]));

/** The protocol's rows by their names. */
export const METHODS: ReadonlyMap<string, Method> = /* @__PURE__ */ byName(METHOD);

/** The row of a method by its name. */
export const rowOf = (name: string): Method | undefined => METHODS.get(name);

/** Throws unless `row` is itself one of `rows` that `from` sends as a `kind`. */
export function ownRow(
  rows: ReadonlyMap<string, Method>,
  row: Method,
  from: Method["from"],
  kind: Method["kind"] = row.kind,
): void {
  if (rows.get(row?.name) !== row || row.from !== from || row.kind !== kind)
    throw new TypeError(`${String(row?.name)}: not a row of METHOD for a ${kind} of the ${from}`);
}

/** The host features that handlers of these rows serve: what `initialize` may name. */
export function hostFeaturesOf(rows: Iterable<Method>): string[] {
  const names = [...rows].flatMap(({ feature }) =>
    feature?.side === "host" ? [feature.name] : [],
  );
  return [...new Set(names)].sort();
}
