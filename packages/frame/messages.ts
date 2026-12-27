/**
 * The messages between a page and its sandbox frame (docs/plan.md D5), as
 * strict schemas both sides check: the frame every message from the page,
 * the page every message from the frame. A package's worker can make the
 * frame relay anything, so only `message` and `messages` carry the worker's
 * words, and only as strings.
 *
 * Window messages (one each way, then a MessagePort carries the rest):
 *   frame → parent  { type: "listening", protocol: 1, policy }, `policy` being the
 *                   Content-Security-Policy of the frame's own document (D105)
 *   parent → frame  { type: "connect", protocol: 1 }, with the port
 * Port messages:
 *   page → frame    start, run, send, interrupt, canvas, file, no-file, stop, alive, unpack
 *   frame → page    started, unavailable, failed, past, message, messages, too-long, refused, wants, alive,
 *                   unpacked, not-unpacked
 */
import {
  array,
  boolean,
  type Infer,
  instance,
  literal,
  number,
  object,
  optional,
  packagePath,
  record,
  string,
  union,
} from "../protocol/schema.ts";
import { MAX_FAILURE } from "./failure.ts";

export const FRAME_PROTOCOL = 1;

const workerId = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });
/** The longest text a message carries. Of a longer one the page hears its length (docs/plan.md D240). */
export const MAX_TEXT = 16 * 1024 * 1024;
const text = string({ maxLength: MAX_TEXT });

/**
 * The id of the request that a message begins to answer, for one that is too long to be read (docs/plan.md D240):
 * an answer whose `id` stands before its result, as JSON-RPC's own examples write it. One that only says so gains nothing:
 * its worker can as well send a short answer.
 */
export function answeredIn(message: string): number | undefined {
  const answer =
    /^\s*\{\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"id"\s*:\s*([1-9]\d{0,14})\s*,\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"(?:result|error)"\s*:/;
  const id = answer.exec(message.slice(0, 200))?.[1];
  return id === undefined ? undefined : Number(id);
}

/** The longest address of a refused request that is told: a longer one is cut. */
export const MAX_ADDRESS = 500;
const words = string({ maxLength: MAX_FAILURE });
const count = number({ integer: true, minimum: 1, maximum: Number.MAX_SAFE_INTEGER });

/**
 * A request that runs a program, and the most its worker may send for it (docs/plan.md D133): the
 * id the worker knows it by, how many items, how many lines in their texts, and how long their
 * messages are together. The page says it just before it sends the request.
 */
const run = object(
  { type: literal("run"), worker: workerId, id: count, items: count, lines: count, length: count },
  { strict: true },
);
export type RunBound = Omit<Infer<typeof run>, "type" | "worker">;

/** What the browser hands over of a canvas; one without a class hands none. */
const canvas = instance(
  (globalThis.OffscreenCanvas ?? class {}) as typeof OffscreenCanvas,
  "OffscreenCanvas",
);
const last = instance((globalThis.MessagePort ?? class {}) as typeof MessagePort, "MessagePort");

export const listening = object(
  {
    type: literal("listening"),
    protocol: literal(FRAME_PROTOCOL),
    // The policy the frame's document carries, which the page compares with its own (D105).
    policy: string({ maxLength: 4096 }),
  },
  { strict: true },
);

/**
 * The policy a frame document says it runs under: its `<meta http-equiv>` policy, the one
 * the build wrote (a header's policy adds `sandbox` and `frame-ancestors`, which a meta
 * tag cannot carry). Empty when there is none.
 */
export function policyOf(doc: Document | undefined): string {
  return (
    doc?.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.getAttribute("content") ??
    ""
  );
}
export const connect = object(
  { type: literal("connect"), protocol: literal(FRAME_PROTOCOL) },
  { strict: true },
);

/**
 * The page's question whether the frame still lives, and the frame's answer, with the same id (docs/plan.md
 * D231). It is the frame's own: no worker can send it.
 */
const alive = object({ type: literal("alive"), id: count }, { strict: true });

export const toFrame = union([
  object(
    {
      type: literal("start"),
      worker: workerId,
      entry: packagePath,
      module: boolean(),
      files: record(instance(Blob, "Blob")),
      // The worker's lazy files (docs/plan.md D189): all it may ask for by `wants`.
      lazy: optional(array(packagePath)),
      // The worker reads an interrupt word (docs/plan.md D165): said only to an isolated frame.
      interrupt: optional(literal(true)),
    },
    { strict: true },
  ),
  run,
  object({ type: literal("send"), worker: workerId, message: text }, { strict: true }),
  // Names a run of the worker that was stopped, by its id, and no value: the frame knows what it
  // stores, and stores it only once the worker computes that run.
  object({ type: literal("interrupt"), worker: workerId, id: count }, { strict: true }),
  // The canvas that a run of the worker asked for (D203), handed over: what the worker draws on it
  // goes to the frame that shows it, and so does its last picture, on the port `last`, which this
  // frame keeps: once, before the run's answer, an `ImageBitmap`, or `null` for none.
  object({ type: literal("canvas"), worker: workerId, id: count, canvas, last }, { strict: true }),
  // The lazy file the worker asked for (D189), or why it did not come.
  object(
    { type: literal("file"), worker: workerId, path: packagePath, file: instance(Blob, "Blob") },
    { strict: true },
  ),
  object(
    { type: literal("no-file"), worker: workerId, path: packagePath, message: text },
    { strict: true },
  ),
  object({ type: literal("stop"), worker: workerId }, { strict: true }),
  alive,
  // A stored file of the package, checked, the size it unpacks to and the type of the result; and the script
  // of the worker that does it, the framework's own (docs/plan.md D19).
  object(
    {
      type: literal("unpack"),
      id: count,
      file: instance(Blob, "Blob"),
      size: number({ integer: true, minimum: 0 }),
      mime: string({ maxLength: 100 }),
      script: instance(Blob, "Blob"),
    },
    { strict: true },
  ),
]);
export type ToFrame = Infer<typeof toFrame>;

export const fromFrame = union([
  object({ type: literal("started"), worker: workerId }, { strict: true }),
  // What the worker says of its failure, and its stack, which is for the console alone (docs/plan.md D233).
  object(
    { type: literal("unavailable"), worker: workerId, message: words, stack: optional(words) },
    { strict: true },
  ),
  object(
    { type: literal("failed"), worker: workerId, message: words, stack: optional(words) },
    { strict: true },
  ),
  // The frame stopped the worker for what it sent, and why, in the frame's own words (docs/plan.md D240).
  object({ type: literal("past"), worker: workerId, message: words }, { strict: true }),
  object({ type: literal("message"), worker: workerId, message: text }, { strict: true }),
  // What the worker said since the last one, in order, each a `message` of its own (D133).
  object({ type: literal("messages"), worker: workerId, messages: array(text) }, { strict: true }),
  // The worker sent a message longer than one may be: its length, and the request it answers, if it does (docs/plan.md D240).
  object(
    { type: literal("too-long"), worker: workerId, length: count, answers: optional(count) },
    { strict: true },
  ),
  object(
    { type: literal("refused"), worker: workerId, what: string({ maxLength: MAX_ADDRESS }) },
    { strict: true },
  ),
  // The worker asks for one of the lazy files its start named, by its path alone (D189).
  object({ type: literal("wants"), worker: workerId, path: packagePath }, { strict: true }),
  alive,
  // The file of the `unpack` with this id, or why there is none: the frame's own words, as `alive` is.
  object({ type: literal("unpacked"), id: count, file: instance(Blob, "Blob") }, { strict: true }),
  object({ type: literal("not-unpacked"), id: count, message: words }, { strict: true }),
]);
export type FromFrame = Infer<typeof fromFrame>;

/**
 * The words a renderer frame says itself (docs/plan.md D103): the page hands them over in the
 * `render` message, in the language of the output's view; the frame fetches nothing. `couldNotDraw`
 * has a `{message}` for the renderer's error.
 */
export const frameTexts = object(
  {
    couldNotDraw: string({ maxLength: 500 }),
    lang: string({ maxLength: 35 }),
    dir: union([literal("ltr"), literal("rtl")]),
  },
  { strict: true },
);
export type FrameTexts = Infer<typeof frameTexts>;
