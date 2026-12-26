/**
 * The page's side of a program's canvas (docs/plan.md D203): the frame that shows it, a renderer
 * frame (`render-host.ts`) whose module is the canvas switch's (`packages/sandbox/canvas/`). The
 * frame makes the canvas and hands it over once; the page hands it on to the worker of the run
 * (`Connection.canvas`), and draws and reads nothing itself. From then on the frame says what the
 * reader does on it, which counts only while the frame has the focus (`whileFocused`).
 *
 * How many pixels a unit has is decided here: the screen's, less where the canvas is shown narrower
 * than it is, and never more than `MAX_CANVAS_PIXELS` come to in all.
 */
import {
  type CanvasInput,
  type CanvasParams,
  type CanvasView,
  MAX_CANVAS_EVENTS,
  MAX_CANVAS_PIXELS,
} from "../protocol/canvas.ts";
import type { CanvasShown, GivenCanvas } from "../sandbox/switch.ts";
import type { PackageIndex } from "./package-index.ts";
import type { FrameTexts } from "../frame/messages.ts";
import { type Drawing, drawInFrame } from "./render-host.ts";
import { canvasFrame } from "./switches.ts";

/** The room around the canvas for the ring of its focus, in CSS pixels. */
const RING = 3;

/** The most pixels a unit gets for each way: more is sharper than an eye sees. */
const SHARPEST = 4;

/** How the canvas of `size` is to be drawn where `room` CSS pixels are for its width. */
export function ratioFor(
  { width, height }: { readonly width: number; readonly height: number },
  room: number,
  screen: number,
): number {
  const shown = room > 0 ? Math.min(1, room / width) : 1;
  const most = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
  const ratio = Math.min(shown * screen, SHARPEST, most);
  return Math.max(0.01, Math.floor(ratio * 1000) / 1000);
}

/** What the page's view says of the canvas now. */
export type CanvasLook = Pick<CanvasShown, "alt" | "hint" | "scheme" | "ground" | "held" | "over">;

export interface CanvasOptions {
  container: HTMLElement;
  packages: Pick<PackageIndex, "rendererFrameSource">;
  /** What the program asked for: its size, and what it reads. */
  asked: Pick<CanvasParams, "width" | "height" | "keys" | "pointer">;
  /** Asked for when the frame connects and at each `update()`. */
  look(): CanvasLook;
  /** The canvas, once: for the worker of the run, with how it is shown. */
  onCanvas(given: GivenCanvas, view: CanvasView): void;
  /** How it is shown changed. */
  onView(view: CanvasView): void;
  /** What the reader did on it, while it had the focus; once that is gone, only what comes up. */
  onInput(events: CanvasInput[]): void;
  /** The reader pressed Escape on it: the page takes the focus. */
  onLeave(): void;
  title?: string;
  texts?: FrameTexts;
  /** The page's design tokens, from the view that draws the item. */
  tokens?: (names: readonly string[]) => Readonly<Record<string, string>>;
  /** The frame went: it loaded a second document, or reported another policy. */
  onRemoved?: () => void;
}

/** An event that only ends what was down. */
const ends = (event: CanvasInput): boolean =>
  event.type === "key" ? !event.down : event.buttons === 0;

/** How long a press waits for the page to hear that the frame has the focus, in milliseconds, and with how many events after it. */
const FOCUS_LATE = 2000;
const MOST_WAITING = 256;

/**
 * Gives on what the reader did on the frame, as far as it counts: all of it while `has` says that the frame has the
 * focus, else only what ends what was down.
 *
 * The press that gives the frame the focus counts. A frame runs in a process of its own, so its word of that press may come
 * before the browser tells the page of the focus, on a slow device by a second. The press then waits, with what
 * follows it, and counts once `has` holds. What waited is given in lists of at most `MAX_CANVAS_EVENTS`, a message each.
 */
export function whileFocused(
  has: () => boolean,
  give: (events: CanvasInput[]) => void,
): { say(events: readonly CanvasInput[]): void; stop(): void } {
  let waiting: CanvasInput[] = [];
  let until = 0;
  const pass = (events: readonly CanvasInput[], all: boolean) => {
    const some = all ? [...events] : events.filter(ends);
    for (let at = 0; at < some.length; at += MAX_CANVAS_EVENTS)
      give(some.slice(at, at + MAX_CANVAS_EVENTS));
  };
  const look = () => {
    if (waiting.length === 0) return;
    const late = performance.now() >= until;
    const focused = has() && !late;
    if (!focused && !late && waiting.length <= MOST_WAITING) {
      requestAnimationFrame(look);
      return;
    }
    const events = waiting;
    waiting = [];
    pass(events, focused);
  };
  return {
    say(events) {
      if (waiting.length > 0) waiting.push(...events);
      else if (has() || !events.some((e) => e.type === "pointer" && !ends(e))) pass(events, has());
      else {
        waiting = [...events];
        until = performance.now() + FOCUS_LATE;
        requestAnimationFrame(look);
      }
    },
    stop() {
      waiting = [];
    },
  };
}

/** Shows a canvas for a program in `container`. Rejects while the switch is off. */
export async function drawCanvas(
  options: CanvasOptions,
): Promise<Pick<Drawing, "close" | "update">> {
  const frame = await canvasFrame();
  if (!frame) throw new Error("sandbox.canvas is off: no program has a canvas");
  const { container, asked, look } = options;
  let given = false;
  let told = "";
  const view = (): CanvasView => {
    const { scheme, held } = look();
    const ratio = ratioFor(asked, container.clientWidth - 2 * RING, devicePixelRatio);
    return { ratio, scheme, held };
  };
  const changed = () => {
    drawing.update();
    const now = view();
    if (!given || JSON.stringify(now) === told) return;
    told = JSON.stringify(now);
    options.onView(now);
  };
  let shown: HTMLIFrameElement | undefined;
  const input = whileFocused(
    () =>
      shown !== undefined && (shown.getRootNode() as Document | ShadowRoot).activeElement === shown,
    options.onInput,
  );
  const drawing = drawInFrame({
    container,
    packages: options.packages,
    renderer: {
      module: "own",
      source: frame.source(),
      state: (tokens): CanvasShown => ({
        ...asked,
        keys: asked.keys === true,
        pointer: asked.pointer === true,
        ...look(),
        ratio: view().ratio,
        accent: tokens["--pg-accent"],
        ring: RING,
      }),
      said(data, iframe) {
        const said = frame.read(data);
        if (said?.type === "canvas") {
          if (given) return;
          given = true;
          const now = view();
          told = JSON.stringify(now);
          options.onCanvas({ canvas: said.canvas, last: said.last }, now);
        } else if (said?.type === "input") {
          shown = iframe;
          input.say(said.events);
        } else if (said) options.onLeave();
      },
    },
    ...(options.title === undefined ? {} : { title: options.title }),
    ...(options.texts === undefined ? {} : { texts: options.texts }),
    ...(options.tokens === undefined ? {} : { tokens: options.tokens }),
    onRemoved() {
      stop();
      options.onRemoved?.();
    },
  });
  const sizes = new ResizeObserver(changed);
  sizes.observe(container);
  // Another screen, or another zoom of the page.
  let screen: MediaQueryList | undefined;
  const watch = () => {
    screen?.removeEventListener("change", watch);
    if (screen) changed();
    screen = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    screen.addEventListener("change", watch);
  };
  watch();
  function stop(): void {
    input.stop();
    sizes.disconnect();
    screen?.removeEventListener("change", watch);
  }
  return {
    update: changed,
    close() {
      stop();
      drawing.close();
    },
  };
}
