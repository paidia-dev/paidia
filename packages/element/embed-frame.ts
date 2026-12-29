/**
 * The framed embed's client (docs/plan.md D101, docs/framed-embed.md): a playground in a frame of
 * the playgrounds' host, for a page that does not run the elements itself, and its handle.
 *
 *   import { embedFrame } from "@paidia/core/embed-frame";
 *   const pg = embedFrame("#here", {
 *     page: "https://play.example.org/paidia/embed/",
 *     language: "python",
 *     code: 'print("hi")',
 *   });
 *   pg.addEventListener("input", (e) => save(e.detail.value));
 *   await pg.setCode('print("bye")');
 *   await pg.run(); // refused (`foreign-code`) until the reader pressed Run on that code
 *
 * The frame is `page` (the `embed/` directory of a built directory, `paidia site --embed-page`)
 * with the language and the code in its fragment, which no server sees. It has no `sandbox`
 * attribute: the page is a document of another origin that holds the sandboxed frames itself.
 *
 * Messages (`embed-messages.ts`): only those whose `source` is the frame's window and whose origin
 * is the page URL's are read. A message from another origin before the handshake (a redirect, a
 * navigation) fails it with `origin`; after it, the message is dropped. The page's `ready` names
 * its version (another fails the handshake with `version`); the client then makes one `getCode`,
 * which pins the client's origin on the page's side, and `ready` resolves: the page tells its
 * events only after that. A page that says no `ready` in 10 s fails the handshake with
 * `timeout`. A call made before then waits for it, and fails with the handshake's error if the
 * handshake fails. Every call ends: it fails with `EmbedError` code `timeout` 10 s
 * after it was made (`timeoutMs` changes it), with the page's code (`foreign-code`, …) when the
 * page refuses it, and with `closed` after `dispose()`.
 */
import type { OutputStatus } from "../data/snapshot.ts";
import { ERROR_CODES, type PlaygroundErrorCode } from "../protocol/error.ts";
import {
  CALL_TIMEOUT_MS,
  type CallResult,
  type CallType,
  dropper,
  EMBED_VERSION,
  type EmbedEventDetail,
  type EmbedEventName,
  type EmbedMessage,
  fragmentOf,
  isAnswer,
  isLang,
  MAX_CODE,
  readFragment,
  readMessage,
  type SentBy,
} from "./embed-messages.ts";

export type { EmbedEventDetail, EmbedEventName } from "./embed-messages.ts";

export interface EmbedFrameOptions {
  /** The framed embed's page: the URL of `embed/` in a built directory, resolved against the document's. */
  page: string | URL;
  /** The language package: a name or an alias of the directory's index. */
  language: string;
  /** The program the playground starts with: foreign to the page, so it runs on the reader's press. */
  code?: string;
  /**
   * The language of the texts the reader meets (default: the document's `lang`, when it is a tag
   * the page takes; else none).
   */
  lang?: string;
  /** How the code is shown and edited, as the element's `editor` attribute (default `full`). */
  editor?: "none" | "plain" | "basic" | "full";
  /**
   * The toolbar's controls, as the element's `toolbar` attribute: names separated by spaces (default
   * `run stop`). The page leaves out what it does not take, `reset` among it (docs/framed-embed.md).
   * With `copy` the frame may write to the clipboard (`allow="clipboard-write"`).
   */
  toolbar?: string;
  /** The frame's accessible name (default: the language). */
  title?: string;
  /**
   * Whether the frame takes the height of what it shows, now and as that changes (default true).
   * It is the `height` of the frame's own style, so `min-height` and `max-height` of the page's
   * CSS hold beside it. `false`: the frame's height is the page's CSS alone.
   */
  autoHeight?: boolean;
  /** The most the frame grows to, in CSS pixels (default 2000); past it the frame scrolls. */
  maxHeight?: number;
}

/** `maxHeight` by default: some eighty lines, and no program that prints for ever fills the page. */
const MAX_HEIGHT = 2000;

export interface EmbedCallOptions {
  /** Milliseconds before the call fails with `timeout` (default 10 000). */
  timeoutMs?: number;
}

/**
 * Why a call failed: a playground's own code (`foreign-code`, `timeout`, …), or one of the frame's.
 * `closed`: after `dispose()`. `origin`, `version`: the handshake's. `error`: any other failure, which
 * the message tells, and a code of a newer page that this client does not know.
 */
export type EmbedErrorCode = PlaygroundErrorCode | "closed" | "origin" | "version" | "error";

/** A code the page sent, as this client knows it. The page is no judge of the client's own codes. */
const codeOf = (code: string): EmbedErrorCode =>
  (ERROR_CODES as readonly string[]).includes(code) ? (code as PlaygroundErrorCode) : "error";

/** What a run came to, by output: its status, and its error when it failed. */
export interface EmbedRunResult {
  outputs: Record<string, EmbedOutputResult>;
}
export interface EmbedOutputResult {
  status: OutputStatus;
  error?: { code: EmbedErrorCode; message: string };
}

/** A call the page refused or did not answer. */
export class EmbedError extends Error {
  readonly code: EmbedErrorCode;
  constructor(code: EmbedErrorCode, message: string) {
    super(message);
    this.name = "EmbedError";
    this.code = code;
  }
}

/** The events of an `EmbedFrame`, each a `CustomEvent` whose detail the page's message gave. */
export type EmbedFrameEventMap = { [N in EmbedEventName]: CustomEvent<EmbedEventDetail<N>> };

/** A call from the moment it is made: its timer runs from then, sent or not. */
interface Call {
  type: CallType;
  message: Record<string, unknown>;
  resolve(value: unknown): void;
  reject(error: EmbedError): void;
  timer: ReturnType<typeof setTimeout>;
  /** Its id once sent. */
  id?: number;
}

/**
 * A playground in a frame, and the calls a framing page makes of it. `embedFrame()` makes one; a
 * handle is no class a page can construct, so the page URL's checks and origin are always
 * `embedFrame()`'s.
 */
export interface EmbedFrame extends EventTarget {
  /** The frame: put it where the playground goes; its width is the page's CSS. */
  readonly frame: HTMLIFrameElement;
  /**
   * Resolves when the page listens and the channel is pinned both ways; fails with the handshake's
   * error (`origin`, `version`, `timeout`, `closed`), as every call made before it does.
   */
  readonly ready: Promise<void>;
  /**
   * Runs the code (`by: "site"`), all of it or the `output` named (one id or several), as the
   * element's `run(output)`. Refused with `foreign-code` until the reader pressed Run on that text;
   * their own typing after it runs too.
   */
  run(output?: string | readonly string[], options?: EmbedCallOptions): Promise<EmbedRunResult>;
  /** Replaces the code with `code`, foreign to the page. */
  setCode(code: string, options?: EmbedCallOptions): Promise<void>;
  /** The code as the reader sees it. */
  getCode(options?: EmbedCallOptions): Promise<string>;
  /** Removes the frame and stops listening; the calls not yet answered fail with `closed`. */
  dispose(): void;
  /** As `EventTarget`'s, typed by `EmbedFrameEventMap`. */
  addEventListener<K extends EmbedEventName>(
    type: K,
    listener: (this: EmbedFrame, event: EmbedFrameEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener<K extends EmbedEventName>(
    type: K,
    listener: (this: EmbedFrame, event: EmbedFrameEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions,
  ): void;
}

/** The handle `embedFrame()` makes: not exported, so its constructor is this module's alone. */
class Handle extends EventTarget implements EmbedFrame {
  readonly frame: HTMLIFrameElement;
  readonly ready: Promise<void>;
  /** The page's origin, from its URL: a message from any other is not the page's. */
  readonly #origin: string;
  #next = 1;
  /** Calls made and not yet sent: they wait for the handshake. */
  readonly #waiting = new Set<Call>();
  /** Calls sent, by id. */
  readonly #sent = new Map<number, Call>();
  #state: "opening" | "open" | "failed" = "opening";
  #handshaking = false;
  #failure: EmbedError | undefined;
  readonly #warn = dropper("embed-frame");
  readonly #listener = (event: MessageEvent) => this.#receive(event);
  #settle!: { resolve(): void; reject(error: EmbedError): void };
  /** Ends the handshake with `timeout` when the page says no `ready` in 10 s. */
  readonly #mute: ReturnType<typeof setTimeout>;
  /** The most the frame grows to; `undefined`: its height is not followed. */
  readonly #maxHeight: number | undefined;

  /** `origin` is the page's, from its URL that `embedFrame()` checked. */
  constructor(frame: HTMLIFrameElement, origin: string, maxHeight: number | undefined) {
    super();
    this.frame = frame;
    this.#origin = origin;
    this.#maxHeight = maxHeight;
    this.ready = new Promise((resolve, reject) => {
      this.#settle = { resolve, reject };
    });
    // A page that never answers: nobody may be awaiting `ready`, and that is no error.
    this.ready.catch(() => {});
    addEventListener("message", this.#listener);
    // A wrong `page`, a directory built without the page, a policy without `frame-src`: no `ready`.
    this.#mute = setTimeout(() => {
      this.#fail(
        new EmbedError("timeout", `the embed's page did not say ready in ${CALL_TIMEOUT_MS} ms`),
      );
    }, CALL_TIMEOUT_MS);
  }

  async run(
    output?: string | readonly string[],
    options?: EmbedCallOptions,
  ): Promise<EmbedRunResult> {
    const answer = await this.#call("run", output === undefined ? {} : { output }, options);
    const outputs = Object.entries(answer.outputs).map(([id, { status, error }]) => [
      id,
      { status, ...(error ? { error: { ...error, code: codeOf(error.code) } } : {}) },
    ]);
    return { outputs: Object.fromEntries(outputs) };
  }

  async setCode(code: string, options?: EmbedCallOptions): Promise<void> {
    checkCode(code, "setCode(code)");
    await this.#call("setCode", { code }, options);
  }

  getCode(options?: EmbedCallOptions): Promise<string> {
    return this.#call("getCode", {}, options);
  }

  dispose(): void {
    removeEventListener("message", this.#listener);
    this.frame.remove();
    const closed = new EmbedError("closed", "the embed's frame was removed");
    this.#fail(closed);
    for (const call of [...this.#sent.values()]) this.#end(call).reject(closed);
  }

  /**
   * Makes a call: checked against the table, timed from now, sent once the handshake is done (the
   * handshake's own at once), and failed with the handshake's error if it fails.
   */
  #call<T extends CallType>(
    type: T,
    params: object,
    options: EmbedCallOptions = {},
    handshake = false,
  ): Promise<CallResult<T>> {
    const timeoutMs = options.timeoutMs ?? CALL_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
      return Promise.reject(
        new TypeError(`EmbedFrame.${type}: timeoutMs is ${timeoutMs}, not a number above zero`),
      );
    const message = { ...params, type, id: 1 };
    if (!readMessage("parent", message).ok)
      return Promise.reject(
        new TypeError(`EmbedFrame.${type}: ${JSON.stringify(params)} is no call the page takes`),
      );
    if (this.#failure) return Promise.reject(this.#failure);
    return new Promise((resolve, reject) => {
      const call: Call = {
        type,
        message,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer: setTimeout(() => {
          this.#end(call).reject(
            new EmbedError("timeout", `the embed's page did not answer ${type} in ${timeoutMs} ms`),
          );
        }, timeoutMs),
      };
      if (this.#state === "open" || handshake) this.#send(call);
      else this.#waiting.add(call);
    });
  }

  #send(call: Call): void {
    call.id = this.#next++;
    this.#sent.set(call.id, call);
    this.frame.contentWindow?.postMessage({ ...call.message, id: call.id }, this.#origin);
  }

  /** The call taken out of every list, its timer stopped. */
  #end(call: Call): Call {
    clearTimeout(call.timer);
    this.#waiting.delete(call);
    if (call.id !== undefined) this.#sent.delete(call.id);
    return call;
  }

  /** The handshake failed: `ready` and every call still waiting fail with `error`. */
  #fail(error: EmbedError): void {
    if (this.#failure) return;
    clearTimeout(this.#mute);
    this.#failure = error;
    this.#state = "failed";
    this.#settle.reject(error);
    for (const call of [...this.#waiting]) this.#end(call).reject(error);
  }

  #receive(event: MessageEvent): void {
    // Another window's message is for someone else.
    if (event.source === null || event.source !== this.frame.contentWindow) return;
    if (event.origin !== this.#origin) {
      // The frame went elsewhere (a redirect, a navigation): before the handshake, that ends it.
      if (this.#state === "opening")
        this.#fail(
          new EmbedError("origin", `the embed's frame is on ${event.origin}, not ${this.#origin}`),
        );
      else this.#warn("a message from another origin than the page's");
      return;
    }
    const read = readMessage("page", event.data);
    if (!read.ok) {
      this.#warn(read.reason);
      return;
    }
    const handle = this.#on[read.message.type] as (message: EmbedMessage) => void;
    handle(read.message);
  }

  /** What the client does with each message the page sends. */
  readonly #on: { [K in SentBy<"page">]: (message: EmbedMessage<K>) => void } = {
    ready: (message) => {
      if (this.#state !== "opening" || this.#handshaking) {
        this.#warn("a second ready");
        return;
      }
      if (message.version !== EMBED_VERSION) {
        this.#fail(
          new EmbedError(
            "version",
            `the embed's page speaks version ${message.version}, this client ${EMBED_VERSION}`,
          ),
        );
        return;
      }
      this.#handshaking = true;
      clearTimeout(this.#mute);
      // The handshake: a first call, which pins this page's origin on the page's side.
      this.#call("getCode", {}, {}, true).then(
        () => {
          if (this.#state !== "opening") return;
          this.#state = "open";
          this.#settle.resolve();
          for (const call of [...this.#waiting]) {
            this.#waiting.delete(call);
            this.#send(call);
          }
        },
        (error: EmbedError) => this.#fail(error),
      );
    },
    event: (message) => {
      if (this.#state !== "open") {
        this.#warn("an event before ready");
        return;
      }
      if (message.name === "resize" && this.#maxHeight !== undefined)
        setHeight(this.frame, Math.min(message.detail.height, this.#maxHeight));
      this.dispatchEvent(new CustomEvent(message.name, { detail: message.detail }));
    },
    result: (message) => {
      const call = this.#sent.get(message.id);
      if (call === undefined) this.#warn("an answer to no call");
      else if (!isAnswer(call.type, message.value))
        this.#warn(`an answer to ${call.type} of the wrong shape`);
      else this.#end(call).resolve(message.value);
    },
    error: (message) => {
      const call = this.#sent.get(message.id);
      if (call === undefined) this.#warn("an answer to no call");
      else this.#end(call).reject(new EmbedError(codeOf(message.code), message.message));
    },
  };
}

/** Gives `frame` a height that holds `inside` pixels, its border and padding beside them. */
function setHeight(frame: HTMLIFrameElement, inside: number): void {
  const css = getComputedStyle(frame);
  const around =
    css.boxSizing === "border-box"
      ? [css.borderTopWidth, css.borderBottomWidth, css.paddingTop, css.paddingBottom]
      : [];
  frame.style.height = `${around.reduce((sum, width) => sum + (Number.parseFloat(width) || 0), inside)}px`;
}

function checkCode(code: unknown, what: string): void {
  if (typeof code !== "string" || code.length > MAX_CODE)
    throw new TypeError(`${what} is not a string of at most ${MAX_CODE} characters`);
}

/**
 * A frame of the framed embed's page with `options.language` and `options.code`, appended to
 * `target` (an element, or a selector of one), and its handle. A wrong argument is a `TypeError`
 * that names it.
 */
export function embedFrame(target: Element | string, options: EmbedFrameOptions): EmbedFrame {
  const parent = typeof target === "string" ? document.querySelector(target) : target;
  if (!(parent instanceof Element))
    throw new TypeError(`embedFrame: target is ${JSON.stringify(String(target))}, not an element`);
  let page: URL;
  try {
    page = new URL(options.page, document.baseURI);
  } catch {
    throw new TypeError(
      `embedFrame: options.page is ${JSON.stringify(String(options.page))}, not a URL`,
    );
  }
  if (page.protocol !== "https:" && page.protocol !== "http:")
    throw new TypeError(`embedFrame: options.page is ${page.href}, not an http: or https: URL`);
  if (options.code !== undefined) checkCode(options.code, "embedFrame: options.code");
  const { autoHeight = true, maxHeight = MAX_HEIGHT } = options;
  if (!(maxHeight > 0))
    throw new TypeError(
      `embedFrame: options.maxHeight is ${maxHeight}, not a number of pixels above zero`,
    );
  const own = document.documentElement.lang;
  const lang = options.lang ?? (own && isLang(own) ? own : undefined);
  const { language, code, editor, toolbar } = options;
  const given: Parameters<typeof fragmentOf>[0] = { language, code, lang, editor, toolbar };
  page.hash = fragmentOf(given);
  const read = readFragment(page.hash);
  if (!read.ok)
    throw new TypeError(
      `embedFrame: options.${read.key} is ${JSON.stringify(given[read.key])}, which the page does not take`,
    );
  const frame = document.createElement("iframe");
  frame.title = options.title ?? options.language;
  // Copy's press: Chromium lets a frame of another origin write to the clipboard only with this.
  if (toolbar?.split(/\s+/).includes("copy")) frame.allow = "clipboard-write";
  frame.src = page.href;
  const handle = new Handle(frame, page.origin, autoHeight ? maxHeight : undefined);
  parent.append(frame);
  return handle;
}
