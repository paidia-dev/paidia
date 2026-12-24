/**
 * The page's side of a program's canvas (docs/plan.md D203): the frame that shows it, a renderer
 * frame (`render-host.ts`) whose module is the canvas switch's (`packages/sandbox/canvas/`). The
 * frame makes the canvas and hands it over once; the page hands it on to the worker of the run
 * (`Connection.canvas`), and draws and reads nothing itself. From then on the frame says what the
 * reader does on it, which counts only while the frame has the focus.
 *
 * How many pixels a unit has is decided here: the screen's, less where the canvas is shown narrower
 * than it is, and never more than `MAX_CANVAS_PIXELS` come to in all.
 */
import {
  type CanvasInput,
  type CanvasParams,
  type CanvasView,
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
          const root = iframe.getRootNode() as Document | ShadowRoot;
          const events =
            root.activeElement === iframe ? said.events : said.events.filter((e) => ends(e));
          if (events.length > 0) options.onInput(events);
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
