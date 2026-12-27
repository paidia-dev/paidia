/**
 * The page's side of the sandbox frame (docs/plan.md D5): opens a hidden
 * `<iframe sandbox="allow-scripts">` on a frame document, connects to it
 * over a MessagePort, and starts a package's workers in it. Every message
 * from the frame is checked (../frame/messages.ts) before anything reads it.
 *
 * `Launcher` is what the engine needs of it, so that the engine can be
 * tested without a browser.
 */
import { logOnce } from "../data/log-once.ts";
import { workerError } from "../frame/failure.ts";
import { fromFrame, listening, type RunBound } from "../frame/messages.ts";
import { expectedPolicy, type FrameKind, policyMatches } from "../sandbox/frame/policy.ts";
import type { GivenCanvas } from "../sandbox/switch.ts";
import { PlaygroundError } from "../protocol/error.ts";
import { own } from "../protocol/freeze.ts";
import { is } from "../protocol/schema.ts";
import { type Channel, Listeners } from "./channel.ts";
import { diagnoseSandbox } from "./diagnosis.ts";
import { whyNotLoaded } from "../data/not-loaded.ts";
import { type PolicyWatch, watchPolicy } from "./policy.ts";
import { sink } from "./sink.ts";

export interface Launched {
  channel: Channel;
  /**
   * Resolves when the worker's entry ran; rejects if it could not start (the variant is unavailable),
   * with the worker's own error, whose `stack` is the worker's (`workerError`), or a remote's.
   */
  ready: Promise<void>;
  /**
   * Called when the worker fails after it started. `error` is a remote's (`PlaygroundError`), with what
   * its close said; the frame's, which stopped it for what it sent (`output-too-long`, D240); or the worker's own, whose `stack` is the worker's (`workerError`).
   */
  onFailed(handler: (message: string, error?: Error) => void): void;
  /** What the worker tried to reach outside its files. */
  refused: readonly string[];
  /**
   * Called with the length of each message longer than one may be, in place of its text, and the id of the request
   * that it answers, if it does (D240). None where the text comes.
   */
  onTooLong?: (handler: (length: number, answers?: number) => void) => void;
  /**
   * Says what the worker may send for a run about to be sent to it: past it the frame stops the
   * worker (D133). None on a remote, whose own limits hold it.
   */
  bound?: (run: RunBound) => void;
  /** Interrupts a worker started with `interrupt` once it computes the run `id`, which was stopped (D165). */
  interrupt?: (id: number) => void;
  /** Hands the worker the canvas that its run `id` asked for (D203). None on a remote. */
  canvas?: (id: number, given: GivenCanvas) => void;
  stop(): void;
}

/** The files of a worker that come when it first asks for them (D189). */
export interface LazyFiles {
  /** Their paths: all it may ask for. */
  readonly paths: readonly string[];
  /** The file at one of `paths`; rejects with why it did not come. */
  get(path: string): Promise<Blob>;
}

/** What a start may say beside the worker's script and its files. */
export interface StartOptions {
  /** The worker reads an interrupt word, and the frame is isolated (D165). */
  readonly interrupt?: boolean;
  readonly lazy?: LazyFiles;
}

export interface Launcher {
  start(
    id: string,
    entry: string,
    module: boolean,
    files: Record<string, Blob>,
    options?: StartOptions,
  ): Launched;
  /**
   * Asks the frame whether it lives (D231): true once it answers, false once it said nothing at all for
   * `ms` in which the page could have heard it, or was closed. None where there is no frame to lose.
   */
  readonly alive?: (ms: number) => Promise<boolean>;
  /**
   * Whether a script of the page took the frame out of it, as a router that replaces what is in the page
   * may: the frame's workers ended with it. `onRemoved` calls `then` when that happens (D247).
   */
  readonly removed?: () => boolean;
  readonly onRemoved?: (then: () => void) => void;
  /**
   * Unpacks a file stored as brotli (D19) to `size` bytes, as a Blob of the type `mime`, in a worker that runs
   * `script`; rejects with why it could not. None on a remote, which holds the files itself.
   */
  readonly unpack?: (file: Blob, size: number, mime: string, script: Blob) => Promise<Blob>;
  close(): void;
}

export class FrameError extends Error {}

/** Why a file did not come, as the frame takes a text. */
const whyNot = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 2000);

/** How many refused requests a launched worker remembers. */
const MAX_REFUSED = 100;

/**
 * The steps in which a frame's silence is counted, in ms. A page that stood still (a long script, a frozen tab,
 * a computer that slept) gets to its timer before it hears what the frame said meanwhile, and the frame
 * may have stood still with it. So each timer counts for one step, however late it comes.
 */
const STEP_MS = 250;

/** How long an inline frame has to say `listening` (docs/plan.md D88). */
export const INLINE_HELLO_MS = 2_000;

/**
 * Opens an inline frame, `<iframe sandbox="allow-scripts" srcdoc>` (D88), and
 * waits two seconds for it to say `listening`. A page's policy that forbids the
 * frame's script keeps it silent: the frame is removed and the error is
 * `frame-policy`, which names the fixes. Nothing assumes the page allows it.
 */
export async function openInlineFrame(
  html: string,
  options: {
    policy: FrameKind;
    /** Directives the page's switches add to the policy the frame must report (D119). */
    extra?: readonly string[];
    parent?: HTMLElement;
    timeoutMs?: number;
  },
): Promise<Launcher> {
  // The caller's own keys: a `timeoutMs` on `Object.prototype` neither stretches nor cuts the wait.
  const given = own(options);
  try {
    return await openFrameOnce(
      { srcdoc: html },
      { ...given, timeoutMs: given.timeoutMs ?? INLINE_HELLO_MS },
    );
  } catch (error) {
    if (!(error instanceof FrameError)) throw error;
    const failure = new PlaygroundError(
      "frame-policy",
      "the inline sandbox frame said nothing within 2 s: the page's Content-Security-Policy most likely forbids it (an inline frame inherits the page's policy). " +
        "Either copy the frame files (`paidia frames <dir>`), serve them from the site, add `frame-src 'self'` to the page's policy and call configure({ frames: <their URL> }), " +
        "or relax script-src and default-src for the page. `paidia headers --cdn <url>` prints the policy lines for a page that loads the files from a CDN.",
    );
    logOnce(failure);
    throw failure;
  }
}

/** Opens a frame document and waits until it listens. */
export async function openFrame(
  url: string,
  options: {
    policy: FrameKind;
    /** Directives the page's switches add to the policy the frame must report (D119). */
    extra?: readonly string[];
    parent?: HTMLElement;
    timeoutMs?: number;
    loadGraceMs?: number;
  },
): Promise<Launcher> {
  // Failures are reported as the three frame codes: the cause goes to the console once.
  try {
    return await openFrameOnce({ url }, options);
  } catch (error) {
    if (!(error instanceof FrameError)) throw error;
    const failure = await diagnoseSandbox(url);
    logOnce(failure);
    throw failure;
  }
}

/** Gives an inline frame its document. Where Trusted Types refuse it, the error also names the way that needs none. */
function setInline(
  iframe: HTMLIFrameElement,
  html: string,
  { setFrameDocument }: Awaited<ReturnType<typeof sink.load>>,
): void {
  try {
    setFrameDocument(iframe, html);
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `${why}. Or serve the frame files (\`paidia frames <dir>\`) and call configure({ frames: <their URL> }): a served frame needs no inline document`,
      { cause },
    );
  }
}

async function openFrameOnce(
  source: { url: string } | { srcdoc: string },
  options: {
    policy: FrameKind;
    /** Directives the page's switches add to the policy the frame must report (D119). */
    extra?: readonly string[];
    parent?: HTMLElement;
    timeoutMs?: number;
    loadGraceMs?: number;
  },
): Promise<Launcher> {
  // The source's own key: a `url` on `Object.prototype` must not turn the pinned text into a URL.
  const served = Object.hasOwn(source, "url") ? (source as { url: string }) : undefined;
  // The options' own keys: nothing on `Object.prototype` changes the waits, the policy or the parent.
  const {
    policy,
    extra = [],
    // Beside the body: a router that swaps the body for the next page's leaves the engine running (D247).
    parent = document.documentElement,
    timeoutMs = 10_000,
    loadGraceMs = 3_000,
  } = own(options);
  const url = served ? served.url : "about:srcdoc";
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", "Playground sandbox");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.hidden = true;
  if (served) iframe.src = served.url;
  else {
    const html = await sink.load().catch(async (cause: unknown) => {
      throw await whyNotLoaded("what gives an inline frame its document", cause);
    });
    setInline(iframe, (source as { srcdoc: string }).srcdoc, html);
  }

  const port = await new Promise<MessagePort>((resolve, reject) => {
    let grace: ReturnType<typeof setTimeout> | undefined;
    let policyWatch: PolicyWatch | undefined;
    let answered = false;
    const end = (error: Error) => {
      policyWatch?.end();
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      clearTimeout(grace);
      iframe.remove();
      reject(error);
    };
    const fail = (message: string) => end(new FrameError(message));
    const timer = setTimeout(() => fail(`the sandbox frame did not answer (${url})`), timeoutMs);
    // A frame document says it listens while it loads. One that has loaded and
    // not said so was refused, most often by headers that forbid framing it (a
    // site's `frame-ancestors 'none'` reaching it): fail now, not after the
    // timeout, and say where to look.
    // Chromium fires `load` after the frame's message, Firefox and WebKit
    // before it: only a frame that has not answered by then is suspect.
    iframe.addEventListener("load", () => {
      // An inline frame has its two seconds (`openInlineFrame`), not this grace.
      if (answered || !served) return;
      grace = setTimeout(() => fail(`the sandbox frame was refused (${url})`), loadGraceMs);
    });
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow || !is(listening, event.data)) return;
      answered = true;
      // A frame that runs under another policy than its kind's (and its switches') is not connected (D105).
      if (!policyMatches(policy, event.data.policy, extra)) {
        const failure = new PlaygroundError(
          "sandbox-mismatch",
          `the sandbox frame ${url} reports the policy "${event.data.policy.slice(0, 300)}", expected "${expectedPolicy(policy, extra)}" (its script hash apart): the wrong document is served, or it was changed`,
          served ? { url } : {},
        );
        logOnce(failure);
        end(failure);
        return;
      }
      policyWatch?.end();
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      clearTimeout(grace);
      const channel = new MessageChannel();
      // The frame's origin is opaque, so "*" is the only target that reaches it.
      iframe.contentWindow?.postMessage({ type: "connect", protocol: 1 }, "*", [channel.port2]);
      resolve(channel.port1);
    };
    window.addEventListener("message", onMessage);
    // The page's own policy says at once that it refuses the address, and which directive did.
    if (served)
      policyWatch = watchPolicy("frame-src", new URL(url, globalThis.location?.href), (advice) => {
        const failure = new PlaygroundError(
          "frame-policy",
          `the sandbox frame ${url} did not open: ${advice}`,
          { url },
        );
        logOnce(failure);
        end(failure);
      });
    parent.append(iframe);
  });

  interface Running {
    listeners: Listeners;
    started(): void;
    unavailable(why: Error): void;
    failed(why: Error): void;
    /** The frame stopped it, before it had started or after. */
    past(why: PlaygroundError): void;
    tooLong(length: number, answers?: number): void;
    refused: string[];
    /** The worker asks for the file at `path`. */
    wants(path: string): void;
  }
  const workers = new Map<string, Running>();
  // A frame that was taken out has no window, and one that was put back has another.
  const opened = iframe.contentWindow;
  const removed = () => iframe.contentWindow !== opened;
  const removedHandlers: (() => void)[] = [];
  const taken =
    typeof MutationObserver === "undefined"
      ? undefined
      : new MutationObserver(() => {
          if (!removed()) return;
          taken?.disconnect();
          for (const over of [...asked.values()]) over(false);
          for (const then of removedHandlers) then();
        });
  for (const holder of new Set([parent, document.documentElement]))
    if (holder) taken?.observe(holder, { childList: true });
  /** The questions whether the frame lives that wait for its answer, by id, and how often it said anything. */
  const asked = new Map<number, (lives: boolean) => void>();
  let questions = 0;
  let words = 0;
  /** The files that the frame unpacks, by id. */
  const unpacking = new Map<number, { resolve(file: Blob): void; reject(why: Error): void }>();
  let files = 0;

  port.onmessage = (event: MessageEvent) => {
    const message: unknown = event.data;
    if (!is(fromFrame, message)) return;
    words++;
    if (message.type === "alive") return asked.get(message.id)?.(true);
    if (message.type === "unpacked" || message.type === "not-unpacked") {
      const waits = unpacking.get(message.id);
      unpacking.delete(message.id);
      if (message.type === "unpacked") waits?.resolve(message.file);
      else waits?.reject(new Error(message.message));
      return;
    }
    const worker = workers.get(message.worker);
    if (!worker) return;
    switch (message.type) {
      case "started":
        worker.started();
        break;
      case "unavailable":
        worker.unavailable(workerError(message.message, message.stack));
        break;
      case "failed":
        worker.failed(workerError(message.message, message.stack));
        break;
      case "past":
        worker.past(new PlaygroundError("output-too-long", message.message));
        break;
      case "too-long":
        worker.tooLong(message.length, message.answers);
        break;
      case "message":
        worker.listeners.emit(message.message);
        break;
      case "messages":
        // One of them can end the worker, or its run's frame: the rest go nowhere.
        for (const text of message.messages) {
          if (workers.get(message.worker) !== worker) break;
          worker.listeners.emit(text);
        }
        break;
      case "refused":
        // A worker can repeat a refused request without end: keep the first few.
        if (worker.refused.length < MAX_REFUSED) worker.refused.push(message.what);
        break;
      case "wants":
        worker.wants(message.path);
        break;
    }
  };

  return {
    start(id, entry, module, files, { interrupt = false, lazy } = {}) {
      const listeners = new Listeners();
      const refused: string[] = [];
      const failedHandlers: ((message: string, error: Error) => void)[] = [];
      const tooLongHandlers: ((length: number, answers?: number) => void)[] = [];
      let settle!: { resolve(): void; reject(e: Error): void };
      const ready = new Promise<void>((resolve, reject) => {
        settle = { resolve, reject };
      });
      ready.catch(() => {});
      /**
       * The lazy files on their way to the frame, each asked for once meanwhile. The frame holds to the
       * worker's list too, and the page takes no word for it.
       */
      const coming = new Set<string>();
      const running: Running = {
        listeners,
        refused,
        started: () => settle.resolve(),
        unavailable: (why) => settle.reject(why),
        failed: (why) => {
          for (const h of failedHandlers) h(why.message, why);
        },
        // The one that does not hold does nothing: a promise settles once, and who hears a failure waits for the start.
        past: (why) => {
          settle.reject(why);
          running.failed(why);
        },
        tooLong: (...said) => {
          for (const h of tooLongHandlers) h(...said);
        },
        wants: (path) => {
          if (!lazy?.paths.includes(path) || coming.has(path)) return;
          coming.add(path);
          const answer = (said: object) => {
            coming.delete(path);
            if (workers.get(id) === running) port.postMessage({ worker: id, path, ...said });
          };
          lazy.get(path).then(
            (file) => answer({ type: "file", file }),
            (error: unknown) => answer({ type: "no-file", message: whyNot(error) }),
          );
        },
      };
      workers.set(id, running);
      port.postMessage({
        type: "start",
        worker: id,
        entry,
        module,
        files,
        ...(lazy ? { lazy: [...lazy.paths] } : {}),
        ...(interrupt ? { interrupt } : {}),
      });
      return {
        channel: {
          send: (message) => port.postMessage({ type: "send", worker: id, message }),
          subscribe: listeners.add,
          unsubscribe: listeners.delete,
        },
        ready,
        refused,
        bound: (run) => port.postMessage({ type: "run", worker: id, ...run }),
        canvas: (run, { canvas, last }) =>
          port.postMessage({ type: "canvas", worker: id, id: run, canvas, last }, [canvas, last]),
        ...(interrupt
          ? { interrupt: (run) => port.postMessage({ type: "interrupt", worker: id, id: run }) }
          : {}),
        onFailed: (handler) => failedHandlers.push(handler),
        onTooLong: (handler) => tooLongHandlers.push(handler),
        // Only this start's own worker: a later start under the same id is left running.
        stop: () => {
          if (workers.get(id) !== running) return;
          workers.delete(id);
          port.postMessage({ type: "stop", worker: id });
        },
      };
    },
    alive: (ms) =>
      new Promise((resolve) => {
        if (removed()) return resolve(false);
        const id = ++questions;
        let silent = 0;
        let before = words;
        const timer = setInterval(() => {
          silent = words === before ? silent + STEP_MS : 0;
          before = words;
          if (silent >= ms) over(false);
        }, STEP_MS);
        const over = (lives: boolean) => {
          clearInterval(timer);
          asked.delete(id);
          resolve(lives);
        };
        asked.set(id, over);
        port.postMessage({ type: "alive", id });
      }),
    removed,
    onRemoved: (then) => removedHandlers.push(then),
    unpack: (file, size, mime, script) =>
      new Promise((resolve, reject) => {
        const id = ++files;
        unpacking.set(id, { resolve, reject });
        port.postMessage({ type: "unpack", id, file, size, mime, script });
      }),
    close() {
      taken?.disconnect();
      for (const over of [...asked.values()]) over(false);
      for (const { reject } of unpacking.values())
        reject(new Error("the sandbox frame was closed"));
      unpacking.clear();
      workers.clear();
      port.close();
      iframe.remove();
    },
  };
}
