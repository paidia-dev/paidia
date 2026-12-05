/**
 * The messages between a page and its sandbox frame (docs/plan.md D5), as
 * strict schemas both sides check: the frame every message from the page,
 * the page every message from the frame. A package's worker can make the
 * frame relay anything, so only `message` carries the worker's words, and
 * only as a string.
 *
 * Window messages (one each way, then a MessagePort carries the rest):
 *   frame → parent  { type: "listening", protocol: 1, policy }, `policy` being the
 *                   Content-Security-Policy of the frame's own document (D105)
 *   parent → frame  { type: "connect", protocol: 1 }, with the port
 * Port messages:
 *   page → frame    start, send, stop
 *   frame → page    started, unavailable, failed, message, refused
 */
import { packagePath } from "../protocol/manifest.ts";
import {
  boolean,
  type Infer,
  instance,
  literal,
  object,
  record,
  string,
  union,
} from "../protocol/schema.ts";

export const FRAME_PROTOCOL = 1;

const workerId = string({ pattern: /^[a-z][a-z0-9-]{0,63}$/ });
const text = string({ maxLength: 16 * 1024 * 1024 });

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
    doc
      ?.querySelector('meta[http-equiv="Content-Security-Policy" i]')
      ?.getAttribute("content") ?? ""
  );
}
export const connect = object(
  { type: literal("connect"), protocol: literal(FRAME_PROTOCOL) },
  { strict: true },
);

export const toFrame = union([
  object(
    {
      type: literal("start"),
      worker: workerId,
      entry: packagePath,
      module: boolean(),
      files: record(instance(Blob, "Blob")),
    },
    { strict: true },
  ),
  object({ type: literal("send"), worker: workerId, message: text }, { strict: true }),
  object({ type: literal("stop"), worker: workerId }, { strict: true }),
]);
export type ToFrame = Infer<typeof toFrame>;

export const fromFrame = union([
  object({ type: literal("started"), worker: workerId }, { strict: true }),
  object({ type: literal("unavailable"), worker: workerId, message: text }, { strict: true }),
  object({ type: literal("failed"), worker: workerId, message: text }, { strict: true }),
  object({ type: literal("message"), worker: workerId, message: text }, { strict: true }),
  object({ type: literal("refused"), worker: workerId, what: text }, { strict: true }),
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
