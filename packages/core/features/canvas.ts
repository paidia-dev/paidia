/**
 * The `canvas` feature (docs/plan.md D203): a running program draws on a canvas
 * (`playground/canvas`, docs/protocol.md §5.2.2). The table loads it for a package with an output
 * that names the kind, on a page whose `sandbox.canvas` is `"on"`, before the first start, so that
 * the host names `canvas` at `initialize`; the connection serves it to no other program.
 *
 * It holds no picture. The program's request becomes an item of its output, at once; the view that
 * draws the item takes the canvas (`take`), makes it in a frame, and gives it here for the run's
 * worker. One view has it, the first that the reader sees: a second one of the same output shows the
 * words. A request waits for its view, as one for a line of input waits for the reader.
 *
 * The program's new words replace the item's, at most every `WORDS_MS`, the newest ones: the view says
 * them to a screen reader.
 */
import type { GivenCanvas } from "../../kernel/index.ts";
import { CANVAS_KIND, type CanvasEvent, type CanvasView, type Item } from "../../protocol/index.ts";
import { type CanvasRun, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** The time between two changes of the words. */
const WORDS_MS = 5000;

/** What `feature("canvas")` gives: for the view that draws a canvas's item. */
export interface CanvasApi {
  /**
   * The canvas of the item `item` of `output`: once, for the view that shows it from then on. None for
   * an item that no run draws, or that another view has.
   */
  take(output: string, item: string | undefined): TakenCanvas | undefined;
}

/** A run's canvas in the hands of the view that shows it. */
export interface TakenCanvas {
  /** What the program asked for: its size, and whether it reads the keys and the pointer. */
  readonly asked: {
    readonly width: number;
    readonly height: number;
    readonly keys?: boolean;
    readonly pointer?: boolean;
  };
  /** Hands the canvas to the program, once, with how it is shown; false when the run is over. */
  give(canvas: GivenCanvas, view: CanvasView): boolean;
  /** Tells the program how it is shown now, and what the reader does on it. */
  tell(events: readonly CanvasEvent[]): void;
  /**
   * Whether the program is done with the canvas: `whole`, its worker answered the run, or `cut`, its
   * worker ended with it. A program that was stopped has up to a second for it.
   */
  readonly over: "whole" | "cut" | undefined;
  /** Calls `listener` once it is. */
  onOver(listener: () => void): void;
  /** The view is gone for good: the run stops, as at the reader's Stop. */
  leave(): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    canvas: CanvasApi;
  }
}

export const canvas = coreFeature({
  name: "canvas",
  install: (_host: FeatureHost, core): CanvasApi => {
    /** The canvases that no view has yet, by output: a newer run's takes the place of an older one's. */
    const waiting = new Map<string, { readonly item: string; readonly taken: TakenCanvas }>();

    core.canvas((run: CanvasRun) => {
      const item = `canvas:${run.run}`;
      let ended = false;
      let over: "whole" | "cut" | undefined;
      let listener = () => {};
      let given = false;
      const finish = (cut: boolean) => {
        over = cut ? "cut" : "whole";
        listener();
      };
      let words: { alt: string; size: { width: number; height: number } } | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let said = "";
      const itemNow = ({ alt, size }: NonNullable<typeof words>): Item => ({
        kind: CANVAS_KIND,
        id: item,
        data: { ...size, alt },
      });
      const sayWords = () => {
        clearTimeout(timer);
        timer = undefined;
        if (!words || words.alt === said) return;
        said = words.alt;
        run.show({ ...itemNow(words), op: "replace" });
      };
      return {
        asked: ({ width, height, alt, keys, pointer }, signal) =>
          new Promise<CanvasView>((resolve, reject) => {
            if (words) throw new Error("a run has one canvas");
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
            words = { alt, size: { width, height } };
            said = alt;
            const taken: TakenCanvas = {
              asked: { width, height, ...(keys && { keys }), ...(pointer && { pointer }) },
              give(canvas, view) {
                if (ended || !run.hand(canvas, finish)) return false;
                given = true;
                resolve(view);
                return true;
              },
              tell: (events) => {
                if (!ended) run.tell(events);
              },
              get over() {
                return over;
              },
              onOver: (told) => {
                listener = told;
              },
              leave: () => {
                if (!ended) run.stop();
              },
            };
            waiting.set(run.output, { item, taken: Object.freeze(taken) });
            run.show(itemNow(words));
          }),
        said({ alt }) {
          if (!words) return;
          words.alt = alt;
          if (alt !== said) timer ??= setTimeout(sayWords, WORDS_MS);
        },
        end() {
          ended = true;
          sayWords();
          if (waiting.get(run.output)?.item === item) waiting.delete(run.output);
          if (!given) finish(false);
        },
      };
    });

    return {
      take(output, item) {
        const here = waiting.get(output);
        if (!here || here.item !== item) return undefined;
        waiting.delete(output);
        return here.taken;
      },
    };
  },
});
