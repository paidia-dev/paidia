/**
 * One connection over a package's several workers (docs/protocol.md §4.3): the methods whose row
 * says `every` (`initialize`, `shutdown`, document sync) go to every worker; those whose row says
 * `outputs` to the one serving it; the rest to the one serving `lsp`. `initialize`'s results are merged, the
 * playground capability taken from the outputs worker; what every worker is told if it names a
 * feature (a document's context, D179) is in its list if any names it, and reaches those alone.
 * Requests a worker sends the host get ids of
 * the router's own, so two workers' ids never collide. So do the host's requests a worker gets:
 * integers counted by the router, whatever id the client gave (the kernel's peer gives strings,
 * and a server may take integers alone); the answer goes back under the client's id, and a
 * cancel and the `request` of a message valid during a request (a worker's items, steps, a question
 * for the reader; the host's events for a canvas, which go to the worker of that request alone) are
 * translated the same way. A worker's request that names no request of its own is answered
 * `InvalidRequest` here, and the host hears nothing of it.
 *
 * The workers' side is strings, one per message. The router bounds and parses each once
 * (`parseMessage`), and `onMessage` gets the object, with the worker it came from; `post` takes one.
 * A cancelled run also interrupts a worker in an isolated frame that reads an interrupt word (D165).
 *
 * `send` and `subscribe` are the same connection as strings, for a client under Node.
 *
 * Each worker's answer to `initialize` is read by the row before it counts (D133): one that does
 * not fit is a refusal.
 *
 * A package's workers start by role (D113), so a worker can join after the page initialized
 * the others (`add`, `join`): it is initialized with the page's own `initialize` and receives no
 * broadcast before; and a later `initialize` from a client is answered per worker, from what
 * each answered, so no worker is initialized twice.
 *
 * Of the worker that checks the texts, the one serving `lsp`, it keeps what that was given and has
 * not finished (`line.ts`), which tells what it is at when it falls silent (D208).
 */
import {
  ErrorCodes,
  failure,
  type Id,
  isNotification,
  isRequest,
  isResponse,
  type Message,
  METHOD,
  type Method,
  type NotificationMessage,
  notification,
  parseMessage,
  type RequestMessage,
  type ResponseMessage,
  request,
} from "../protocol/index.ts";
import { member, own } from "../protocol/freeze.ts";
import { workerFeatures } from "../protocol/outputs.ts";
import type { RunBound } from "../frame/messages.ts";
import { type Channel, Listeners, textOf } from "./channel.ts";
import { rowOf } from "./engine/rows.ts";
import { type Given, Line } from "./line.ts";
import { judge, misfit, type Speaker } from "./peer.ts";

export interface RoutedWorker {
  id: string;
  serves: readonly ("lsp" | "outputs")[];
  channel: Channel;
  /** Tells the worker's sandbox frame of a run about to be sent, and its bound (D133). */
  bound?(run: RunBound): void;
  /** Interrupts the run `id` once the worker computes it (D165); only for one that reads an interrupt word. */
  interrupt?(id: number): void;
  /** Hands the worker the canvas that its run `id` asked for (D203); none on a remote. */
  canvas?(id: number, canvas: OffscreenCanvas): void;
}

type Collect = {
  /** The client's id. */
  id: Id;
  row: Method | undefined;
  /** The workers it was sent to: only their answers count. */
  asked: ReadonlySet<RoutedWorker>;
  waiting: number;
  responses: Map<string, ResponseMessage>;
};

/** A host's request that one worker answers. */
type Routed = {
  worker: RoutedWorker;
  /** The client's id. */
  id: Id;
  /** An `initialize`, whose answer is kept like the broadcast's. */
  initialize: boolean;
  /** Whether it runs a program: its row bounds what it prints (D133). Only a run is interrupted (D165). */
  run: boolean;
  /** Its worker has a canvas for it: who hears that the run is over (`Router.canvas`, D203). */
  drawn?: CanvasOver;
};

/** Told once that a run with a canvas is over; `cut`: its worker ended with it. */
export type CanvasOver = (cut: boolean) => void;

/** The features under which every worker that names one is told something. */
const EVERY_FEATURES: readonly string[] = /* @__PURE__ */ Object.values<Method>(METHOD).flatMap(
  (row) => (row.role === "every" && row.feature?.side === "worker" ? [row.feature.name] : []),
);

/** Whether a worker checks the texts it is told: it is the language server. */
export const checks = ({ serves }: Pick<RoutedWorker, "serves">): boolean => serves.includes("lsp");

export class Router implements Channel {
  readonly #workers: RoutedWorker[];
  /** Workers added after construction and not yet initialized: they receive nothing broadcast. */
  readonly #pending = new Set<RoutedWorker>();
  /** Whether a worker was added: from then on `initialize` and `initialized` are per worker. */
  #grew = false;
  /** What each worker answered to `initialize`. */
  readonly #initResults = new Map<string, ResponseMessage>();
  /** The workers that were sent `initialized`. */
  readonly #notified = new Set<string>();
  #initializedSeen = false;
  /** The router's own requests to one worker (a joining worker's `initialize`), by their id. */
  readonly #direct = new Map<
    number,
    { worker: RoutedWorker; resolve: (r: ResponseMessage) => void }
  >();
  /** The id the workers see of the next request, the host's or the router's own. */
  #nextId = 1;
  readonly #listeners = new Listeners();
  /** The host's requests that one worker answers, by the id that worker saw. */
  readonly #routed = new Map<number, Routed>();
  /** The answered runs with a canvas whose worker still has something to do. */
  #drawn: { readonly worker: RoutedWorker; readonly over: CanvasOver }[] = [];
  /** The id the workers saw of each of the host's requests, and who got it: for `$/cancelRequest`. */
  readonly #sent = new Map<Id, { id: number; to: readonly RoutedWorker[] }>();
  /** The host's requests that every worker answers, by the id the workers saw. */
  readonly #collecting = new Map<number, Collect>();
  /** The router's ids for the workers' requests to the host. */
  readonly #fromWorkers = new Map<string, { worker: RoutedWorker; id: Id }>();
  #nextServerId = 1;
  /** What the worker that serves `lsp` was given and has not finished (D208). */
  line = new Line();
  readonly #handlers = new Map<RoutedWorker, (m: string) => void>();
  /** A message from the workers, for who drives them by objects; `length`, its JSON's, if one worker said it. */
  onMessage: (message: Message, from?: Speaker, length?: number) => void = () => {};
  /** Malformed messages, for the host to report. */
  onMalformed: (worker: string, reason: string) => void = () => {};

  constructor(workers: RoutedWorker[]) {
    this.#workers = [...workers];
    for (const worker of workers) this.#listen(worker);
  }

  #listen(worker: RoutedWorker): void {
    const handler = (text: string) => this.#fromWorker(worker, text);
    this.#handlers.set(worker, handler);
    worker.channel.subscribe(handler);
  }

  /** `initialize` requests that came while a worker joined: sent once it has, so they see it. */
  #held: Message[] = [];

  /** Sends what was held while a worker joined, once none is left joining. */
  #release(): void {
    if (this.#pending.size > 0) return;
    for (const message of this.#held.splice(0)) this.post(message);
  }

  /** The workers broadcasts reach: all but those still joining. */
  #live(): RoutedWorker[] {
    return this.#workers.filter((w) => !this.#pending.has(w));
  }

  /**
   * Adds a worker whose role started after the page began (D113). It is `pending`, and gets
   * nothing broadcast, until `join` has initialized it.
   */
  add(worker: RoutedWorker): void {
    this.#grew = true;
    this.#pending.add(worker);
    this.#workers.push(worker);
    this.#listen(worker);
  }

  /**
   * Initializes an added worker as the page did the others: `initialize` with `params` (what the
   * page sent; none if it has not yet, and then the page's own comes through the router), then
   * `initialized` if the page sent it. After this broadcasts reach it.
   */
  async join(worker: RoutedWorker, params: unknown, timeoutMs: number): Promise<void> {
    if (params !== undefined) {
      const id = this.#nextId++;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = await new Promise<ResponseMessage>((resolve, reject) => {
        timer = setTimeout(() => {
          this.#direct.delete(id);
          reject(
            new Error(`the worker ${worker.id} did not answer initialize within ${timeoutMs} ms`),
          );
        }, timeoutMs);
        this.#direct.set(id, { worker, resolve });
        this.sendTo([worker], request(id, METHOD.initialize.name, params));
      }).finally(() => clearTimeout(timer));
      if (answer.error)
        throw new Error(`the worker ${worker.id} refused initialize: ${answer.error.message}`);
      if (this.#initializedSeen) {
        this.#notified.add(worker.id);
        this.sendTo([worker], notification(METHOD.initialized.name, {}));
      }
    }
    this.#pending.delete(worker);
    this.#release();
  }

  /**
   * Tells a notification to those of these workers that take it (the engine's replay of documents
   * to a joined worker): one that needs a feature only to a worker that names it itself.
   */
  tell(workers: readonly RoutedWorker[], message: NotificationMessage): void {
    const feature = rowOf(message.method)?.feature;
    const named = (w: RoutedWorker) =>
      !feature || workerFeatures(this.#initResults.get(w.id)?.result).includes(feature.name);
    this.sendTo(workers.filter(named), message);
  }

  /** Sends a message to these workers alone. */
  sendTo(workers: readonly RoutedWorker[], message: Message): void {
    const text = JSON.stringify(message);
    for (const worker of workers) {
      worker.channel.send(text);
      if (checks(worker)) this.line.sent(message);
    }
  }

  /** The workers that take broadcasts: all, or whether they check the texts. */
  those(check?: boolean): RoutedWorker[] {
    return this.#live().filter((worker) => check === undefined || checks(worker) === check);
  }

  /** The document that the worker which checks the texts is at while the host's request `id` waits for it (`Line.before`). */
  before(id: Id): Given | undefined {
    const sent = this.#sent.get(id);
    return sent && this.line.before(sent.id);
  }

  /** Forgets a worker that failed to join. */
  drop(worker: RoutedWorker): void {
    const handler = this.#handlers.get(worker);
    if (handler) worker.channel.unsubscribe(handler);
    this.#handlers.delete(worker);
    this.#pending.delete(worker);
    if (checks(worker)) this.line = new Line();
    this.#initResults.delete(worker.id);
    const at = this.#workers.indexOf(worker);
    if (at >= 0) this.#workers.splice(at, 1);
    this.#release();
  }

  subscribe = (handler: (message: string) => void): void => this.#listeners.add(handler);
  unsubscribe = (handler: (message: string) => void): void => this.#listeners.delete(handler);

  #serving(what: "lsp" | "outputs"): RoutedWorker | undefined {
    const live = this.#live();
    return live.find((w) => w.serves.includes(what)) ?? live[0];
  }

  /** The worker that answers a method: the one that serves its role, the language server's for any other. */
  #target(row: Method | undefined): RoutedWorker | undefined {
    return this.#serving(row?.role === "outputs" ? "outputs" : "lsp");
  }

  #emit(message: Message, worker?: RoutedWorker, length?: number): void {
    const from = worker && {
      id: worker.id,
      serves: worker.serves,
      initialized: this.#initResults.has(worker.id),
    };
    this.onMessage(message, from, length);
    if (this.#listeners.size > 0) this.#listeners.emit(textOf(message));
  }

  send(text: string): void {
    const message = parseMessage(text);
    if (!(message instanceof Error)) this.post(message);
  }

  /** Sends a message to the workers it is for. */
  post(message: Message): void {
    if (isRequest(message)) this.#request(message);
    else if (isNotification(message)) this.#notify(message);
    else if (isResponse(message) && message.id !== null) {
      // The host answers a worker's request: back to that worker, its own id restored.
      const key = String(message.id);
      const origin = this.#fromWorkers.get(key);
      if (!origin) return;
      this.#fromWorkers.delete(key);
      this.sendTo([origin.worker], { ...message, id: origin.id });
    }
  }

  /**
   * Hands the canvas that the host's run `id` asked for to its worker, once (D203). False for a run
   * that is over, one that has a canvas, and one that takes none. `over` is told once the worker
   * answered the run, stopped or not, and has answered all else it was asked: a page that reads the
   * picture may have to wait for the worker that drew it. Or once the worker is gone (`cut`).
   */
  canvas(id: Id, canvas: OffscreenCanvas, over: CanvasOver): boolean {
    const sent = this.#sent.get(id);
    const routed = sent && this.#routed.get(sent.id);
    if (!sent || !routed?.run || routed.drawn || !routed.worker.canvas) return false;
    routed.drawn = over;
    routed.worker.canvas(sent.id, canvas);
    return true;
  }

  /** Tells the canvases of `worker` that their runs are over, once it has nothing left to answer. */
  #idle(worker: RoutedWorker): void {
    if ([...this.#routed.values()].some((routed) => routed.worker === worker)) return;
    const over = this.#drawn.filter((it) => it.worker === worker);
    this.#drawn = this.#drawn.filter((it) => it.worker !== worker);
    for (const it of over) it.over(false);
  }

  #request(message: RequestMessage): void {
    const row = rowOf(message.method);
    const initialize = row === METHOD.initialize;
    // A client that initializes while a worker joins is answered with that worker in it.
    if (initialize && this.#pending.size > 0) {
      this.#held.push(message);
      return;
    }
    const live = this.#live();
    const id = this.#nextId++;
    const sent = { ...message, id };
    if (row?.role === "every" && live.length > 1) {
      // A worker that already answered `initialize` is not asked again: its answer stands.
      const cached = new Map<string, ResponseMessage>();
      const asked: RoutedWorker[] = [];
      for (const worker of live) {
        const answer = initialize && this.#grew ? this.#initResults.get(worker.id) : undefined;
        if (answer) cached.set(worker.id, answer);
        else asked.push(worker);
      }
      const collect: Collect = {
        id: message.id,
        row,
        asked: new Set(asked),
        waiting: asked.length,
        responses: cached,
      };
      if (asked.length === 0) {
        this.#emit(this.#merge(collect));
        return;
      }
      this.#collecting.set(id, collect);
      this.#sent.set(message.id, { id, to: asked });
      this.sendTo(asked, sent);
      return;
    }
    const worker = this.#target(row);
    if (!worker) {
      this.#emit(failure(message.id, ErrorCodes.MethodNotFound, "no worker"));
      return;
    }
    const { runItems: items, runLines: lines, runLength: length } = row?.limits ?? {};
    const run = items !== undefined && lines !== undefined && length !== undefined;
    this.#routed.set(id, { worker, id: message.id, initialize, run });
    this.#sent.set(message.id, { id, to: [worker] });
    if (run) worker.bound?.({ id, items, lines, length });
    this.sendTo([worker], sent);
  }

  #notify(message: NotificationMessage): void {
    const row = rowOf(message.method);
    if (row === METHOD.cancelRequest) {
      // The workers know the request by the router's id.
      const id = (message.params as { id?: Id } | undefined)?.id;
      const sent = id === undefined ? undefined : this.#sent.get(id);
      if (!sent) return;
      const routed = this.#routed.get(sent.id);
      if (routed?.run) routed.worker.interrupt?.(sent.id);
      this.sendTo(sent.to, notification(message.method, { id: sent.id }));
      return;
    }
    if (row?.during) {
      // Of a request that is over, there is nobody to tell.
      const sent = this.#sent.get(member(message.params, "request") as Id);
      const routed = sent && this.#routed.get(sent.id);
      if (!sent || !routed) return;
      const params = { ...Object(message.params), request: sent.id };
      this.sendTo([routed.worker], notification(message.method, params));
      return;
    }
    if (row?.role !== "every") {
      const worker = this.#target(row);
      if (worker) this.sendTo([worker], message);
      return;
    }
    let told = this.#live();
    if (row === METHOD.initialized) {
      this.#initializedSeen = true;
      // Once workers join late, each is told `initialized` once.
      if (this.#grew) {
        told = told.filter((w) => !this.#notified.has(w.id));
        for (const worker of told) this.#notified.add(worker.id);
      }
    }
    this.tell(told, message);
  }

  #fromWorker(worker: RoutedWorker, text: string): void {
    const parsed = parseMessage(text);
    if (parsed instanceof Error) {
      this.onMalformed(worker.id, parsed.message);
      return;
    }
    // Only what the worker said: an error it did not send is not read off `Object.prototype`.
    const message = own(parsed);
    if (checks(worker)) this.line.heard(message);
    if (isResponse(message)) {
      // Every request a worker gets has an integer id of the router's.
      const id = message.id;
      if (typeof id !== "number") return;
      const direct = this.#direct.get(id);
      if (direct) {
        if (direct.worker !== worker) return;
        this.#direct.delete(id);
        direct.resolve(this.#judged(worker, message));
        return;
      }
      const collect = this.#collecting.get(id);
      if (collect) {
        // One answer per worker asked: a repeat, or a worker still joining, stands in for none.
        if (!collect.asked.has(worker) || collect.responses.has(worker.id)) return;
        const initialize = collect.row === METHOD.initialize;
        collect.responses.set(worker.id, initialize ? this.#judged(worker, message) : message);
        if (--collect.waiting === 0) {
          this.#collecting.delete(id);
          this.#sent.delete(collect.id);
          this.#emit(this.#merge(collect));
        }
        return;
      }
      // Only the worker the request went to may answer it.
      const routed = this.#routed.get(id);
      if (routed?.worker !== worker) return;
      this.#routed.delete(id);
      this.#sent.delete(routed.id);
      const answer = routed.initialize ? this.#judged(worker, message) : message;
      this.#emit({ ...answer, id: routed.id }, worker, text.length);
      if (routed.drawn) this.#drawn.push({ worker, over: routed.drawn });
      if (this.#drawn.length > 0) this.#idle(worker);
    } else if (isRequest(message)) {
      const asked = this.#during(worker, message);
      if (!asked) {
        this.sendTo(
          [worker],
          failure(
            message.id,
            ErrorCodes.InvalidRequest,
            `${message.method}: request names no request of this worker's that runs`,
          ),
        );
        return;
      }
      const id = `router:${this.#nextServerId++}`;
      this.#fromWorkers.set(id, { worker, id: message.id });
      this.#emit({ ...asked, id }, worker);
    } else if (rowOf(message.method) === METHOD.cancelRequest) {
      // A worker cancels a request of its own, which the host knows by the router's id.
      const cancelled = (message.params as { id?: Id } | undefined)?.id;
      for (const [id, origin] of this.#fromWorkers)
        if (origin.worker === worker && origin.id === cancelled)
          this.#emit(notification(message.method, { id }), worker);
    } else {
      // Items and steps of a request the router no longer waits for are dropped. A late one names
      // a number; anything else is reported.
      const told = this.#during(worker, message);
      if (told) this.#emit(told, worker, text.length);
      else if (typeof member(member(message, "params"), "request") !== "number")
        this.onMalformed(worker.id, `${message.method}: request is no id it was sent`);
    }
  }

  /**
   * A worker's message as the host knows it: one of a row valid `during` a request names it by the
   * id the worker saw, which becomes the host's. None if it names no request of the router's that
   * waits for this worker's answer: a host's id (a string, say) would let a worker speak into
   * another worker's run.
   */
  #during<M extends RequestMessage | NotificationMessage>(
    worker: RoutedWorker,
    message: M,
  ): M | undefined {
    if (!rowOf(message.method)?.during) return message;
    const params = member(message, "params");
    const request = member(params, "request");
    const routed = typeof request === "number" ? this.#routed.get(request) : undefined;
    if (routed?.worker !== worker) return undefined;
    return { ...message, params: { ...Object(params), request: routed.id } };
  }

  /** A worker's answer to `initialize`, kept if it fits the row; one that does not is a refusal. */
  #judged(worker: RoutedWorker, message: ResponseMessage): ResponseMessage {
    if (message.error) return message;
    const row: Method = METHOD.initialize;
    const read = judge(METHOD.initialize.result, message.result);
    if (!read.ok)
      return failure(
        message.id,
        ErrorCodes.InternalError,
        `${worker.id}: ${misfit(row, message.result, read.issues)}`,
      );
    this.#initResults.set(worker.id, message);
    return message;
  }

  /** One answer from all: the first error, or the results merged. */
  #merge(collect: Collect): ResponseMessage {
    const responses = this.#workers.flatMap((w) => {
      const r = collect.responses.get(w.id);
      return r ? [{ worker: w, response: r }] : [];
    });
    const failed = responses.find((r) => r.response.error);
    if (failed) return { ...failed.response, id: collect.id };
    if (collect.row !== METHOD.initialize) return { jsonrpc: "2.0", id: collect.id, result: null };
    const lsp = this.#serving("lsp");
    const outputs = this.#serving("outputs");
    const resultOf = (w: RoutedWorker | undefined): object =>
      responses.find((r) => r.worker === w)?.response.result ?? {};
    const base = resultOf(lsp);
    const said = member(resultOf(outputs), "capabilities", "experimental", "playground");
    // What is told to every worker that names its feature is told once any of them does.
    const every = EVERY_FEATURES.filter((name) =>
      responses.some((r) => workerFeatures(r.response.result).includes(name)),
    );
    const playground =
      every.length === 0
        ? said
        : {
            ...Object(said),
            features: [...new Set([...workerFeatures(resultOf(outputs)), ...every])],
          };
    const experimental = { ...Object(member(base, "capabilities", "experimental")) };
    if (playground === undefined) delete experimental["playground"];
    else experimental["playground"] = playground;
    const capabilities = { ...Object(member(base, "capabilities")), experimental };
    return { jsonrpc: "2.0", id: collect.id, result: { ...base, capabilities } };
  }

  /** Stops listening to the workers. */
  close(): void {
    for (const [worker, handler] of this.#handlers) worker.channel.unsubscribe(handler);
    this.#handlers.clear();
    const over = [...this.#drawn.splice(0), ...this.#routed.values()];
    for (const it of over) ("over" in it ? it.over : it.drawn)?.(true);
    this.#routed.clear();
  }
}
