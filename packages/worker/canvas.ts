// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A canvas for a running program (docs/protocol.md §5.2.2, docs/plan.md D203): the page's, where it gives
 * one, on which the program draws picture after picture; else one of the worker's own, whose one picture
 * goes to the page as an image.
 */
import {
  CANVAS_KIND,
  type CanvasEvent,
  type CanvasInput,
  type CanvasParams,
  type CanvasView,
  formatIssues,
  MAX_CANVAS_PIXELS,
  METHOD,
  validate,
} from "../protocol/index.ts";
import type { Item } from "../protocol/public.ts";
import { base64Of } from "./file.ts";

/** What a program asks for (`ctx.canvas`). */
export interface CanvasOptions {
  /** Its size in units, each from 1 to 4000: a unit is a CSS pixel where the page is wide enough. */
  width: number;
  height: number;
  /** What it shows, in words, for a reader who does not see it: 1 to 1000 characters. */
  alt: string;
  /** Whether the program reads keys, and the pointer. The reader then gives the canvas the focus. */
  keys?: boolean;
  pointer?: boolean;
}

export interface Canvas {
  /** Whether it moves. `false`: the page gives none, and shows one picture, the first, as an image. */
  readonly live: boolean;
  /** Its size in units. */
  readonly width: number;
  readonly height: number;
  /** The pixels for each unit now: `context` is scaled by it already. */
  readonly ratio: number;
  /** The colour scheme of the page around it. */
  readonly scheme: "light" | "dark";
  /**
   * The canvas itself, for a library that wants one, or a context other than `context`. A WebGL context of the
   * page's canvas keeps its picture (`preserveDrawingBuffer`), as a 2D one does: clear it for the next one.
   */
  readonly surface: OffscreenCanvas;
  /**
   * Its 2D context, scaled so that 1 is a unit. When the reader's page changes how large a unit is, the
   * picture is kept, scaled, and what was set on the context (colours, a font, a transform) is not: set
   * what a picture needs as you draw it.
   */
  readonly context: OffscreenCanvasRenderingContext2D;
  /**
   * What was drawn since the last call is a picture; the time of the next one, once it is due. The time
   * is the program's own, in milliseconds from its first picture: it stands still while the reader pauses
   * the canvas or does not see it, and a picture may be asked for again at the same time, when the page
   * wants it sharper or in other colours. `null`: there is no next one (not `live`), so end the program. Stop rejects it.
   *
   * For a runtime whose program loops by itself, wrap it in a blocking call, as `ctx.input`
   * (`new WebAssembly.Suspending(() => canvas.frame())`); others use `animate`.
   */
  frame(): Promise<number | null>;
  /** Calls `draw` for each picture with its time, until it gives `false`, the pictures end, or Stop, which rejects. */
  animate(draw: (time: number) => unknown): Promise<void>;
  /**
   * Hears what the reader does, as it comes, between two pictures: the keys and the pointer that the canvas
   * was asked for with, only while it has the focus. What is down when it loses the focus comes up. An
   * error thrown here ends the run, as one in `draw`.
   */
  listen(handler: (event: CanvasInput) => void): void;
  /** Says in new words what the canvas shows. The page reads out the newest every few seconds at most. */
  describe(alt: string): void;
}

/** What the canvas of a run needs of `serve()`. */
interface Host {
  readonly signal: AbortSignal;
  /** Asks the page for its canvas; absent where the host names no feature `canvas`. */
  readonly ask: ((asked: Omit<CanvasParams, "request">) => Promise<CanvasView>) | undefined;
  /** The canvas that the page hands over. */
  readonly take: () => Promise<OffscreenCanvas>;
  /** Hands the page the last picture of it. */
  readonly keep: (picture: ImageBitmap) => void;
  readonly say: (state: { alt: string; held: boolean }) => void;
  readonly emit: (items: Item[]) => boolean;
  /** The kinds the host shows. */
  readonly kinds: readonly string[];
  /** The run waits, and computes again. */
  readonly rests: () => void;
  readonly computes: () => void;
}

/** The time between two messages that say that the program draws: the host takes ten a second. */
const SAY_MS = 250;
/** The pixels for each unit of a picture sent as an image. */
const STILL_RATIO = 2;

/**
 * Keeps the last picture on `surface` for the run's end: a 2D context keeps it, and WebGL is told to. WebGPU has
 * no such setting and loses a picture with the turn that drew it, so each of its is copied before that turn ends.
 * The copy has at most `MAX_CANVAS_PIXELS`, the canvas scaled down where the program made it larger: the page
 * takes no larger picture.
 */
function keeping(surface: OffscreenCanvas) {
  const { getContext } = surface;
  const copy = new OffscreenCanvas(1, 1);
  let copied = false;
  const take = () => {
    copied = false;
    const { width, height } = surface;
    const scale = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
    copy.width = Math.max(1, Math.floor(width * scale));
    copy.height = Math.max(1, Math.floor(height * scale));
    copy.getContext("2d")?.drawImage(surface, 0, 0, copy.width, copy.height);
    copied = true;
  };
  /** Whether WebGPU draws on it, and whether a picture of this turn is still to be copied. */
  let gpu = false;
  let due = false;
  const takeDue = () => {
    if (!due) return;
    due = false;
    try {
      take();
    } catch {
      // No picture is to be had of it.
    }
  };
  surface.getContext = ((kind: OffscreenRenderingContextId | "webgpu", settings?: object) => {
    const keeps = kind === "webgl" || kind === "webgl2";
    const its = keeps ? { ...settings, preserveDrawingBuffer: true } : settings;
    const context = getContext.call(surface, kind as OffscreenRenderingContextId, its);
    if (kind === "webgpu" && context && !gpu) {
      gpu = true;
      const drawn = context as unknown as { getCurrentTexture(): unknown };
      const { getCurrentTexture } = drawn;
      // A picture begins with its texture: what is on it when the program gives up the turn is copied.
      drawn.getCurrentTexture = () => {
        if (!due) queueMicrotask(takeDue);
        due = true;
        return getCurrentTexture.call(drawn);
      };
    }
    return context;
  }) as OffscreenCanvas["getContext"];
  return {
    /** The last picture; none of WebGPU where no copy of one was to be had. */
    last(): ImageBitmap | undefined {
      if (gpu) takeDue();
      else take();
      return copied ? copy.transferToImageBitmap() : undefined;
    },
  };
}

/** The canvas of one run: what `ctx.canvas` calls, what the page's events go to, and the run's end. */
export function canvasOf(host: Host) {
  const { signal } = host;
  let made = false;
  let heard: ((events: readonly CanvasEvent[]) => void) | undefined;
  let done: () => Promise<void> = async () => {};
  let end = () => {};

  const canvas = async (options: CanvasOptions): Promise<Canvas | undefined> => {
    signal.throwIfAborted();
    const { width, height, keys, pointer } = options;
    let { alt } = options;
    /** Throws for what does not fit the protocol: a size, or no words. */
    const check = () => {
      const read = validate(METHOD.canvas.params, { ...options, alt, request: 0 });
      if (!read.ok) throw new TypeError(`canvas: ${formatIssues(read.issues)}`);
    };
    check();
    if (made) throw new Error("canvas: a run has one");
    made = true;

    const { ask, kinds } = host;
    if (!ask && typeof OffscreenCanvas !== "function") {
      // Nothing draws here (Node.js): the words stand for the picture.
      const words = kinds.includes(CANVAS_KIND)
        ? { kind: CANVAS_KIND, data: { width, height, alt } }
        : { kind: "text/plain", data: alt };
      host.emit([words]);
      return undefined;
    }

    let view: CanvasView = { ratio: STILL_RATIO, scheme: "light", held: false };
    /** What came before the canvas itself did. */
    const early: CanvasEvent[] = [];
    heard = (events) => void early.push(...events);
    if (ask)
      view = await ask({
        width,
        height,
        alt,
        ...(keys ? { keys } : {}),
        ...(pointer ? { pointer } : {}),
      });
    const surface = ask ? await host.take() : new OffscreenCanvas(1, 1);
    const kept = ask && keeping(surface);
    let context: OffscreenCanvasRenderingContext2D | null = null;
    /** Gives the canvas the pixels it is to have, with the picture on it. */
    const resize = () => {
      const [wide, high] = [width, height].map((side) =>
        Math.max(1, Math.round(side * view.ratio)),
      );
      if (surface.width === wide && surface.height === high) return;
      const before = context && new OffscreenCanvas(surface.width, surface.height);
      before?.getContext("2d")?.drawImage(surface, 0, 0);
      surface.width = wide as number;
      surface.height = high as number;
      context?.setTransform(surface.width / width, 0, 0, surface.height / height, 0, 0);
      if (before) context?.drawImage(before, 0, 0, width, height);
    };
    resize();

    let drawn = false;
    let over = false;
    /** The page shows the canvas otherwise than it was drawn for. */
    let stale = false;
    /** When the program's time began, and since when it stands still. */
    let from = 0;
    let stood: number | undefined;
    /** Who waits for the next picture, and whether the last one had its time on the screen. */
    let waiter: { go(): void; stop(why: unknown): void } | undefined;
    let shown = false;
    /** What a listener threw, until a call of the program's has it. */
    let broken: { error: unknown } | undefined;

    let said = Number.NEGATIVE_INFINITY;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => {
      clearTimeout(timer);
      timer = undefined;
      said = performance.now();
      if (!over && !signal.aborted) host.say({ alt, held: stood !== undefined });
    };
    /** Says that the program draws, or its new words: soon. */
    const say = () => {
      const rest = said + SAY_MS - performance.now();
      if (rest <= 0) tell();
      else timer ??= setTimeout(tell, rest);
    };

    /** Goes on with the program, or stands still, as the page wants it now. */
    const look = () => {
      if (!waiter) return;
      if (view.held && stood === undefined) {
        stood = performance.now();
        tell();
      }
      if (!view.held && stood !== undefined) {
        from += performance.now() - stood;
        stood = undefined;
      }
      if (shown && (!view.held || stale)) waiter.go();
    };
    const listeners: ((event: CanvasInput) => void)[] = [];
    heard = (events) => {
      for (const event of events) {
        if (event.type === "view") {
          const { ratio, scheme, held } = event;
          stale ||= ratio !== view.ratio || scheme !== view.scheme;
          view = { ratio, scheme, held };
          look();
          continue;
        }
        try {
          for (const listener of listeners) listener(event);
        } catch (error) {
          broken ??= { error };
          waiter?.stop(error);
        }
      }
    };
    heard(early);
    signal.addEventListener("abort", () => waiter?.stop(signal.reason), { once: true });

    /** One picture's time on the screen. */
    const paint = (then: () => void) =>
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(then)
        : setTimeout(then, 16);
    const still = async () => {
      if (over) return;
      over = true;
      let item: Item = { kind: "text/plain", data: alt };
      if (kinds.includes("image/png"))
        try {
          const file = await surface.convertToBlob({ type: "image/png" });
          const base64 = base64Of(new Uint8Array(await file.arrayBuffer()));
          item = { kind: "image/png", data: { base64, alt, width, height } };
        } catch {
          // No picture is to be had of it, as of WebGL that lost the graphics card: the words stand for it.
        }
      host.emit([item]);
    };
    done = async () => {
      if (broken) throw broken.error;
      if (!ask) return still();
      if (timer !== undefined) tell();
    };
    end = () => {
      over = true;
      clearTimeout(timer);
      try {
        const last = kept?.last();
        if (last) host.keep(last);
      } catch {
        // No picture is to be had of it: the page shows its words.
      }
    };

    const frame = async (): Promise<number | null> => {
      signal.throwIfAborted();
      if (broken) throw broken.error;
      if (waiter) throw new Error("frame: one at a time");
      if (!drawn) {
        drawn = true;
        from = performance.now();
        return 0;
      }
      if (!ask || over) {
        if (!ask) await still();
        return null;
      }
      const draws = () => {
        if (stood === undefined && !view.held) say();
      };
      draws();
      // A busy browser may give no picture for seconds: the program waits for it, and does not hang.
      const late = setInterval(draws, SAY_MS);
      host.rests();
      try {
        shown = false;
        await new Promise<void>((go, stop) => {
          waiter = { go, stop };
          look();
          paint(() => {
            shown = true;
            look();
          });
        });
      } finally {
        clearInterval(late);
        waiter = undefined;
        host.computes();
      }
      if (stale) resize();
      stale = false;
      return (stood ?? performance.now()) - from;
    };

    return {
      live: ask !== undefined,
      width,
      height,
      surface,
      get ratio() {
        return view.ratio;
      },
      get scheme() {
        return view.scheme;
      },
      get context() {
        if (context) return context;
        context = surface.getContext("2d");
        if (!context) throw new Error("canvas: it has a context of another kind");
        context.setTransform(surface.width / width, 0, 0, surface.height / height, 0, 0);
        return context;
      },
      frame,
      async animate(draw) {
        for (let time = await frame(); time !== null; time = await frame())
          if (draw(time) === false) return;
      },
      listen: (handler) => void listeners.push(handler),
      describe(words) {
        if (words === alt) return;
        const before = alt;
        alt = words;
        try {
          check();
        } catch (error) {
          alt = before;
          throw error;
        }
        if (ask && !over) say();
      },
    };
  };

  return {
    canvas,
    hear: (events: readonly CanvasEvent[]) => heard?.(events),
    /** The program ended by itself: throws what a listener threw. */
    done: () => done(),
    /** The run is over, however it ended: its last picture goes out before its answer. */
    end: () => end(),
  };
}
